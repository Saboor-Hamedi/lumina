//! Dedicated SQLite + FTS5 Browser History Store (`browser_history.rs`)
//!
//! Features:
//! - WAL-mode SQLite persistence with `UNIQUE(canonical_key)` deduplication.
//! - Repeat searches (e.g. searching "what is rust" multiple times, even with
//!   varying search-engine tracking params) update the existing row in-place
//!   and atomically increment `visit_count` instead of creating duplicates.
//! - External-content FTS5 virtual table (`browser_history_fts`) synchronized
//!   via SQLite triggers for sub-millisecond prefix & BM25 full-text search.
//! - Individual entry deletion and instant bulk clear.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserHistoryEntry {
    pub id: i64,
    pub url: String,
    pub title: String,
    pub domain: String,
    pub search_query: Option<String>,
    pub visits: i64,
    pub visited_at: i64,
}

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Decodes basic percent-encoded UTF-8 query values (`+` -> space, `%XX` -> byte).
fn percent_decode_query_val(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = &raw[i + 1..i + 3];
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                } else {
                    out.push(b'%');
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn collapse_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Extracts a normalized domain (`example.com`, without `www.`) from an HTTP(S) URL.
pub fn extract_domain(url: &str) -> String {
    let trimmed = url.trim();
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let authority = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .to_lowercase();
    let host_no_port = authority.split(':').next().unwrap_or("");
    host_no_port
        .strip_prefix("www.")
        .unwrap_or(host_no_port)
        .to_string()
}

/// Extracts a search query string from common search engine & YouTube URLs
/// (Google, DuckDuckGo, Bing, Perplexity, YouTube, Wikipedia, GitHub).
pub fn extract_search_query_from_url(url: &str) -> Option<String> {
    let (_, query_and_frag) = url.split_once('?')?;
    let query_part = query_and_frag.split('#').next().unwrap_or(query_and_frag);
    let domain = extract_domain(url);

    let param_keys: &[&str] = if domain.contains("youtube.com") {
        &["search_query", "q"]
    } else if domain.contains("google.")
        || domain.contains("duckduckgo.com")
        || domain.contains("bing.com")
        || domain.contains("perplexity.ai")
        || domain.contains("github.com")
    {
        &["q"]
    } else if domain.contains("wikipedia.org") {
        &["search"]
    } else {
        return None;
    };

    for pair in query_part.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if param_keys.contains(&k) {
                let decoded = collapse_whitespace(&percent_decode_query_val(v));
                if !decoded.is_empty() {
                    return Some(decoded);
                }
            }
        }
    }
    None
}

/// Builds a deterministic deduplication key (`canonical_key`) for a visit.
/// - Search engine queries collapse by `(domain, normalized_query)` so searching
///   "what is rust" twice updates the exact same row even when Google/YouTube adds
///   dynamic tracking query params (`ved`, `ei`, `gs_lcrp`, `oq`, etc.).
/// - Regular URLs normalize host casing, trailing slash, and strip common tracking params.
pub fn build_canonical_key(url: &str, explicit_query: Option<&str>) -> (String, Option<String>) {
    let domain = extract_domain(url);
    let extracted_query = explicit_query
        .map(collapse_whitespace)
        .filter(|q| !q.is_empty())
        .or_else(|| extract_search_query_from_url(url));

    if let Some(q) = extracted_query {
        let key = format!("search:{}:{}", domain, q.to_lowercase());
        return (key, Some(q));
    }

    let trimmed = url.trim();
    let without_frag = trimmed.split('#').next().unwrap_or(trimmed);
    let (base, query_opt) = match without_frag.split_once('?') {
        Some((b, q)) => (b, Some(q)),
        None => (without_frag, None),
    };

    let normalized_base = base.trim_end_matches('/').to_lowercase();
    let cleaned_query = query_opt.map(|q| {
        let mut kept: Vec<&str> = q
            .split('&')
            .filter(|pair| {
                let k = pair.split('=').next().unwrap_or("").to_lowercase();
                !k.is_empty()
                    && !k.starts_with("utm_")
                    && !matches!(
                        k.as_str(),
                        "fbclid" | "gclid" | "si" | "ved" | "ei" | "gs_lcrp" | "oq" | "sourceid"
                    )
            })
            .collect();
        kept.sort_unstable();
        kept.join("&")
    });

    let canonical = match cleaned_query {
        Some(q) if !q.is_empty() => format!("url:{}?{}", normalized_base, q),
        _ => format!("url:{}", normalized_base),
    };
    (canonical, None)
}

/// Sanitizes arbitrary user input into a safe FTS5 prefix MATCH query.
/// Punctuation, quotes, and FTS5 operators are stripped so search can never error.
pub fn build_browser_fts5_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .take(10)
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();

    if tokens.is_empty() {
        return None;
    }

    Some(tokens.join(" AND "))
}

pub struct BrowserHistoryStore {
    conn: Connection,
}

impl BrowserHistoryStore {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create browser history directory: {e}"))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("Failed to open browser history SQLite DB: {e}"))?;
        let store = Self { conn };
        store.init_schema()?;
        Ok(store)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        let store = Self { conn };
        store.init_schema()?;
        Ok(store)
    }

    fn init_schema(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                r#"
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = NORMAL;
                PRAGMA busy_timeout = 5000;

                CREATE TABLE IF NOT EXISTS browser_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    canonical_key TEXT NOT NULL UNIQUE,
                    url TEXT NOT NULL,
                    title TEXT NOT NULL,
                    domain TEXT NOT NULL,
                    search_query TEXT NOT NULL DEFAULT '',
                    visit_count INTEGER NOT NULL DEFAULT 1,
                    first_visited_at INTEGER NOT NULL,
                    last_visited_at INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_browser_history_last_visited
                    ON browser_history(last_visited_at DESC);

                CREATE INDEX IF NOT EXISTS idx_browser_history_url
                    ON browser_history(url);

                CREATE VIRTUAL TABLE IF NOT EXISTS browser_history_fts USING fts5(
                    title,
                    url,
                    search_query,
                    domain,
                    content='browser_history',
                    content_rowid='id',
                    tokenize='unicode61 remove_diacritics 2'
                );

                CREATE TRIGGER IF NOT EXISTS browser_history_ai AFTER INSERT ON browser_history BEGIN
                    INSERT INTO browser_history_fts(rowid, title, url, search_query, domain)
                    VALUES (new.id, new.title, new.url, new.search_query, new.domain);
                END;

                CREATE TRIGGER IF NOT EXISTS browser_history_ad AFTER DELETE ON browser_history BEGIN
                    INSERT INTO browser_history_fts(browser_history_fts, rowid, title, url, search_query, domain)
                    VALUES ('delete', old.id, old.title, old.url, old.search_query, old.domain);
                END;

                CREATE TRIGGER IF NOT EXISTS browser_history_au
                    AFTER UPDATE OF title, url, search_query, domain ON browser_history BEGIN
                    INSERT INTO browser_history_fts(browser_history_fts, rowid, title, url, search_query, domain)
                    VALUES ('delete', old.id, old.title, old.url, old.search_query, old.domain);
                    INSERT INTO browser_history_fts(rowid, title, url, search_query, domain)
                    VALUES (new.id, new.title, new.url, new.search_query, new.domain);
                END;
                "#,
            )
            .map_err(|e| format!("Failed to initialize browser history schema: {e}"))
    }

    /// Upserts a visit: inserts on first sight or increments `visit_count` and updates
    /// `last_visited_at` in-place on duplicates (zero duplicate rows).
    pub fn record_visit(
        &self,
        url: &str,
        title: Option<&str>,
        explicit_query: Option<&str>,
        timestamp_ms: Option<i64>,
    ) -> Result<BrowserHistoryEntry, String> {
        let trimmed_url = url.trim();
        if !trimmed_url.starts_with("http://") && !trimmed_url.starts_with("https://") {
            return Err("Only http:// and https:// URLs can be recorded".to_string());
        }

        let ts = timestamp_ms.unwrap_or_else(now_epoch_ms);
        let domain = extract_domain(trimmed_url);
        let (canonical_key, detected_query) = build_canonical_key(trimmed_url, explicit_query);
        let search_query_str = detected_query.clone().unwrap_or_default();

        let clean_title = title
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(ToOwned::to_owned)
            .or_else(|| detected_query.clone())
            .unwrap_or_else(|| domain.clone());

        self.conn
            .execute(
                r#"
                INSERT INTO browser_history (
                    canonical_key, url, title, domain, search_query,
                    visit_count, first_visited_at, last_visited_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?6)
                ON CONFLICT(canonical_key) DO UPDATE SET
                    url = excluded.url,
                    title = CASE
                        WHEN excluded.title != '' AND excluded.title != excluded.domain THEN excluded.title
                        WHEN browser_history.title != '' THEN browser_history.title
                        ELSE excluded.title
                    END,
                    search_query = CASE
                        WHEN excluded.search_query != '' THEN excluded.search_query
                        ELSE browser_history.search_query
                    END,
                    visit_count = browser_history.visit_count + 1,
                    last_visited_at = MAX(browser_history.last_visited_at, excluded.last_visited_at)
                "#,
                params![canonical_key, trimmed_url, clean_title, domain, search_query_str, ts],
            )
            .map_err(|e| format!("Failed to record browser history visit: {e}"))?;

        self.get_by_canonical_key(&canonical_key)?
            .ok_or_else(|| "Recorded history entry could not be read back".to_string())
    }

    /// Updates the title for an existing visit without double-counting `visit_count`.
    pub fn update_title(&self, url: &str, title: &str) -> Result<bool, String> {
        let clean_title = title.trim();
        if clean_title.is_empty() {
            return Ok(false);
        }
        let (canonical_key, _) = build_canonical_key(url, None);
        let affected = self
            .conn
            .execute(
                "UPDATE browser_history SET title = ?1 WHERE canonical_key = ?2",
                params![clean_title, canonical_key],
            )
            .map_err(|e| format!("Failed to update history title: {e}"))?;
        Ok(affected > 0)
    }

    fn get_by_canonical_key(&self, canonical_key: &str) -> Result<Option<BrowserHistoryEntry>, String> {
        self.conn
            .query_row(
                r#"
                SELECT id, url, title, domain, search_query, visit_count, last_visited_at
                FROM browser_history
                WHERE canonical_key = ?1
                "#,
                params![canonical_key],
                map_row,
            )
            .optional()
            .map_err(|e| format!("Failed to fetch history entry: {e}"))
    }

    /// Searches history using SQLite FTS5 BM25 when `query` is non-empty,
    /// or returns the most recent entries when `query` is blank.
    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<BrowserHistoryEntry>, String> {
        let capped_limit = limit.clamp(1, 500) as i64;
        let trimmed = query.trim();

        if trimmed.is_empty() {
            let mut stmt = self
                .conn
                .prepare(
                    r#"
                    SELECT id, url, title, domain, search_query, visit_count, last_visited_at
                    FROM browser_history
                    ORDER BY last_visited_at DESC
                    LIMIT ?1
                    "#,
                )
                .map_err(|e| format!("Failed to prepare recent history query: {e}"))?;
            let rows = stmt
                .query_map(params![capped_limit], map_row)
                .map_err(|e| format!("Failed to query recent history: {e}"))?;
            return rows
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| format!("Failed to read history row: {e}"));
        }

        if let Some(fts_query) = build_browser_fts5_query(trimmed) {
            let mut stmt = self
                .conn
                .prepare(
                    r#"
                    SELECT h.id, h.url, h.title, h.domain, h.search_query, h.visit_count, h.last_visited_at
                    FROM browser_history_fts f
                    JOIN browser_history h ON h.id = f.rowid
                    WHERE browser_history_fts MATCH ?1
                    ORDER BY bm25(browser_history_fts, 4.0, 1.5, 5.0, 2.0) ASC,
                             h.visit_count DESC,
                             h.last_visited_at DESC
                    LIMIT ?2
                    "#,
                )
                .map_err(|e| format!("Failed to prepare FTS5 history query: {e}"))?;
            let rows = stmt
                .query_map(params![fts_query, capped_limit], map_row)
                .map_err(|e| format!("Failed to execute FTS5 history search: {e}"))?;
            return rows
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| format!("Failed to read FTS5 history row: {e}"));
        }

        // Fallback LIKE search for pure-punctuation queries
        let like_pattern = format!("%{}%", trimmed.to_lowercase());
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT id, url, title, domain, search_query, visit_count, last_visited_at
                FROM browser_history
                WHERE LOWER(title) LIKE ?1 OR LOWER(url) LIKE ?1 OR LOWER(search_query) LIKE ?1
                ORDER BY visit_count DESC, last_visited_at DESC
                LIMIT ?2
                "#,
            )
            .map_err(|e| format!("Failed to prepare fallback history search: {e}"))?;
        let rows = stmt
            .query_map(params![like_pattern, capped_limit], map_row)
            .map_err(|e| format!("Failed to run fallback history search: {e}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed to read fallback history row: {e}"))
    }

    /// Deletes a single history entry by `id` (or by `url` fallback). FTS5 trigger cleans the index.
    pub fn delete_entry(&self, id: Option<i64>, url: Option<&str>) -> Result<bool, String> {
        let affected = if let Some(row_id) = id {
            self.conn
                .execute("DELETE FROM browser_history WHERE id = ?1", params![row_id])
                .map_err(|e| format!("Failed to delete history entry by id: {e}"))?
        } else if let Some(raw_url) = url {
            let (canonical_key, _) = build_canonical_key(raw_url, None);
            self.conn
                .execute(
                    "DELETE FROM browser_history WHERE canonical_key = ?1 OR url = ?2",
                    params![canonical_key, raw_url.trim()],
                )
                .map_err(|e| format!("Failed to delete history entry by url: {e}"))?
        } else {
            0
        };
        Ok(affected > 0)
    }

    /// Deletes all browser history entries and rebuilds/optimizes the FTS5 index.
    pub fn clear_all(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                r#"
                DELETE FROM browser_history;
                INSERT INTO browser_history_fts(browser_history_fts) VALUES('optimize');
                "#,
            )
            .map_err(|e| format!("Failed to clear browser history: {e}"))
    }

    pub fn count(&self) -> Result<i64, String> {
        self.conn
            .query_row("SELECT COUNT(*) FROM browser_history", [], |r| r.get(0))
            .map_err(|e| format!("Failed to count browser history: {e}"))
    }
}

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<BrowserHistoryEntry> {
    let sq: String = row.get(4)?;
    Ok(BrowserHistoryEntry {
        id: row.get(0)?,
        url: row.get(1)?,
        title: row.get(2)?,
        domain: row.get(3)?,
        search_query: if sq.is_empty() { None } else { Some(sq) },
        visits: row.get(5)?,
        visited_at: row.get(6)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deduplicates_repeat_searches_and_increments_visit_count() {
        let store = BrowserHistoryStore::open_in_memory().unwrap();

        let first = store
            .record_visit(
                "https://www.google.com/search?q=what+is+rust&oq=what+is+rust&ved=123",
                Some("what is rust - Google Search"),
                None,
                Some(1_000),
            )
            .unwrap();
        assert_eq!(first.visits, 1);
        assert_eq!(first.search_query.as_deref(), Some("what is rust"));

        let second = store
            .record_visit(
                "https://www.google.com/search?q=What%20is%20Rust&ei=999&gs_lcrp=xyz",
                Some("what is rust - Google Search"),
                None,
                Some(2_000),
            )
            .unwrap();
        assert_eq!(second.id, first.id);
        assert_eq!(second.visits, 2);
        assert_eq!(second.visited_at, 2_000);
        assert_eq!(store.count().unwrap(), 1);
    }

    #[test]
    fn fts5_search_matches_prefix_and_sanitizes_punctuation() {
        let store = BrowserHistoryStore::open_in_memory().unwrap();
        store
            .record_visit(
                "https://www.google.com/search?q=what+is+rust",
                Some("what is rust - Google Search"),
                None,
                Some(1_000),
            )
            .unwrap();
        store
            .record_visit(
                "https://doc.rust-lang.org/book/",
                Some("The Rust Programming Language"),
                None,
                Some(2_000),
            )
            .unwrap();

        let hits = store.search("wha rus", 20).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].search_query.as_deref(), Some("what is rust"));

        // Special characters and FTS5 operator keywords never cause a syntax error
        let safe_hits = store.search("rust??? \"(book)\"", 20).unwrap();
        assert_eq!(safe_hits.len(), 1);
        assert!(store.search("rust??? \"NOT\" OR NEAR", 20).is_ok());
    }

    #[test]
    fn update_title_does_not_double_increment_visits() {
        let store = BrowserHistoryStore::open_in_memory().unwrap();
        let rec = store
            .record_visit("https://example.com/docs?utm_source=abc", None, None, Some(1_000))
            .unwrap();
        assert_eq!(rec.visits, 1);

        assert!(store
            .update_title("https://example.com/docs", "Example Docs")
            .unwrap());

        let results = store.search("Example Docs", 10).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].visits, 1);
        assert_eq!(results[0].title, "Example Docs");
    }

    #[test]
    fn individual_delete_and_clear_all_stay_synced_with_fts5() {
        let store = BrowserHistoryStore::open_in_memory().unwrap();
        let a = store
            .record_visit("https://www.google.com/search?q=what+is+rust", None, None, Some(1_000))
            .unwrap();
        let _b = store
            .record_visit("https://www.youtube.com/results?search_query=tauri+v2", None, None, Some(2_000))
            .unwrap();

        assert!(store.delete_entry(Some(a.id), None).unwrap());
        assert_eq!(store.count().unwrap(), 1);
        assert!(store.search("what is rust", 10).unwrap().is_empty());
        assert_eq!(store.search("tauri", 10).unwrap().len(), 1);

        store.clear_all().unwrap();
        assert_eq!(store.count().unwrap(), 0);
        assert!(store.search("tauri", 10).unwrap().is_empty());
    }
}
