//! Tauri IPC commands for Lumina Browser's SQLite + FTS5 History Store.
//!
//! All SQLite operations execute on `spawn_blocking` behind a single lazy
//! `Mutex<Option<BrowserHistoryStore>>` so UI frames and WebView2 drags are never blocked.

use lumina_core::{BrowserHistoryEntry, BrowserHistoryStore};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

static HISTORY_STORE: Mutex<Option<BrowserHistoryStore>> = Mutex::new(None);

fn resolve_history_db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed to resolve app local data dir: {e}"))?;
    Ok(dir.join("lumina-browser-history.db"))
}

fn with_history_store<T, F>(app: &tauri::AppHandle, f: F) -> Result<T, String>
where
    F: FnOnce(&BrowserHistoryStore) -> Result<T, String>,
{
    let mut guard = HISTORY_STORE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.is_none() {
        let db_path = resolve_history_db_path(app)?;
        *guard = Some(BrowserHistoryStore::open(&db_path)?);
    }
    let store = guard
        .as_ref()
        .ok_or_else(|| "Browser history store unavailable".to_string())?;
    f(store)
}

#[tauri::command]
pub async fn browser_history_record(
    app: tauri::AppHandle,
    url: String,
    title: Option<String>,
    search_query: Option<String>,
) -> Result<BrowserHistoryEntry, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_history_store(&app, |store| {
            store.record_visit(&url, title.as_deref(), search_query.as_deref(), None)
        })
    })
    .await
    .map_err(|e| format!("History record task failed: {e}"))?
}

#[tauri::command]
pub async fn browser_history_update_title(
    app: tauri::AppHandle,
    url: String,
    title: String,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_history_store(&app, |store| store.update_title(&url, &title))
    })
    .await
    .map_err(|e| format!("History title update task failed: {e}"))?
}

#[tauri::command]
pub async fn browser_history_search(
    app: tauri::AppHandle,
    query: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<BrowserHistoryEntry>, String> {
    let q = query.unwrap_or_default();
    let lim = limit.unwrap_or(100);
    tauri::async_runtime::spawn_blocking(move || {
        with_history_store(&app, |store| store.search(&q, lim))
    })
    .await
    .map_err(|e| format!("History search task failed: {e}"))?
}

#[tauri::command]
pub async fn browser_history_delete(
    app: tauri::AppHandle,
    id: Option<i64>,
    url: Option<String>,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_history_store(&app, |store| store.delete_entry(id, url.as_deref()))
    })
    .await
    .map_err(|e| format!("History delete task failed: {e}"))?
}

#[tauri::command]
pub async fn browser_history_clear(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_history_store(&app, |store| store.clear_all())
    })
    .await
    .map_err(|e| format!("History clear task failed: {e}"))?
}
