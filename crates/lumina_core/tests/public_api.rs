//! Integration tests for the public `lumina_core` API surface.
//!
//! These exercise the graph builder, in-memory search and vault scanner
//! exactly as downstream consumers (the Tauri bridge) call them.

use lumina_core::graph::{build_graph_data_impl, GraphData, NoteInput};
use lumina_core::scanner::{epoch_ms_to_iso8601, infer_metadata_prop_type, scan_vault_impl};
use lumina_core::search::{search_notes_impl, SearchIndexItem};
use std::fs;
use std::path::PathBuf;

fn note(id: &str, title: &str, wikilinks: &[&str]) -> NoteInput {
    NoteInput {
        id: id.to_string(),
        title: title.to_string(),
        wikilinks: wikilinks.iter().map(|s| s.to_string()).collect(),
    }
}

fn item(id: &str, title: &str, relative_path: &str, tags: &str, content: &str) -> SearchIndexItem {
    SearchIndexItem {
        id: id.to_string(),
        title: title.to_string(),
        relative_path: relative_path.to_string(),
        tags: tags.to_string(),
        content: content.to_string(),
    }
}

// ---------------------------------------------------------------------------
// Graph building
// ---------------------------------------------------------------------------

#[test]
fn graph_links_notes_by_wikilink_title_case_insensitively() {
    let notes = vec![note("1", "Alpha", &["BETA"]), note("2", "Beta", &[])];
    let data: GraphData = build_graph_data_impl(&notes);
    assert_eq!(data.links.len(), 1);
    assert_eq!(data.links[0].source, "1");
    assert_eq!(data.links[0].target, "2");
}

#[test]
fn graph_resolves_extensionless_wikilinks_against_file_titles() {
    let notes = vec![note("1", "Alpha", &["beta"]), note("2", "Beta.md", &[])];
    let data = build_graph_data_impl(&notes);
    assert_eq!(data.links.len(), 1);
    assert_eq!(data.links[0].target, "2");
}

#[test]
fn graph_deduplicates_repeated_wikilinks() {
    let notes = vec![
        note("1", "Alpha", &["Beta", "beta", "BETA"]),
        note("2", "Beta", &[]),
    ];
    let data = build_graph_data_impl(&notes);
    assert_eq!(data.links.len(), 1);
}

#[test]
fn graph_ignores_self_links_and_unknown_targets() {
    let notes = vec![
        note("1", "Alpha", &["Alpha", "Does Not Exist"]),
        note("2", "Beta", &[]),
    ];
    let data = build_graph_data_impl(&notes);
    assert!(data.links.is_empty());
    assert_eq!(data.nodes.len(), 2);
}

#[test]
fn graph_weights_linked_nodes_above_isolated_nodes() {
    let notes = vec![
        note("1", "Alpha", &["Beta"]),
        note("2", "Beta", &[]),
        note("3", "Lonely", &[]),
    ];
    let data = build_graph_data_impl(&notes);
    let val = |id: &str| data.nodes.iter().find(|n| n.id == id).unwrap().val;
    assert!(val("1") > 1);
    assert!(val("2") > 1);
    assert_eq!(val("3"), 1);
}

#[test]
fn graph_handles_empty_input() {
    let data = build_graph_data_impl(&[]);
    assert!(data.nodes.is_empty());
    assert!(data.links.is_empty());
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

#[test]
fn search_returns_no_hits_for_blank_queries() {
    let items = vec![item("1", "Rust", "rust.md", "rust", "body")];
    assert!(search_notes_impl(&items, "", 10).is_empty());
    assert!(search_notes_impl(&items, "   ", 10).is_empty());
}

#[test]
fn search_ranks_exact_title_matches_first() {
    let items = vec![
        item("2", "Rustacean", "a.md", "", ""),
        item("1", "Rust", "b.md", "", ""),
        item("3", "Cooking", "c.md", "", "rust-free kitchen"),
    ];
    let hits = search_notes_impl(&items, "rust", 10);
    assert_eq!(hits[0].id, "1");
    assert!(hits.iter().any(|h| h.id == "2"));
}

#[test]
fn search_respects_the_result_limit() {
    let items: Vec<_> = (0..5)
        .map(|i| item(&i.to_string(), &format!("Rust {}", i), "x.md", "", ""))
        .collect();
    let hits = search_notes_impl(&items, "rust", 2);
    assert_eq!(hits.len(), 2);
}

#[test]
fn search_finds_content_only_matches_with_a_snippet() {
    let items = vec![item(
        "1",
        "Weekly Log",
        "log.md",
        "",
        "we discussed the needle in great detail today",
    )];
    let hits = search_notes_impl(&items, "needle", 10);
    assert_eq!(hits.len(), 1);
    assert!(hits[0].snippet.contains("needle"));
}

#[test]
fn search_excludes_non_matching_items() {
    let items = vec![item("1", "Cooking", "food.md", "recipes", "pasta")];
    assert!(search_notes_impl(&items, "quantum", 10).is_empty());
}

// ---------------------------------------------------------------------------
// Scanner helpers
// ---------------------------------------------------------------------------

#[test]
fn epoch_ms_converts_to_iso8601_utc() {
    assert_eq!(epoch_ms_to_iso8601(0), "1970-01-01T00:00:00.000Z");
    assert_eq!(epoch_ms_to_iso8601(1_767_225_600_000), "2026-01-01T00:00:00.000Z");
    assert_eq!(epoch_ms_to_iso8601(1_767_225_600_123), "2026-01-01T00:00:00.123Z");
}

#[test]
fn epoch_ms_handles_leap_day() {
    // 2024-02-29T00:00:00Z
    assert_eq!(epoch_ms_to_iso8601(1_709_164_800_000), "2024-02-29T00:00:00.000Z");
}

#[test]
fn metadata_prop_type_inference_covers_all_kinds() {
    assert_eq!(infer_metadata_prop_type("status", "anything at all"), "select");
    assert_eq!(infer_metadata_prop_type("priority", "high"), "select");
    assert_eq!(infer_metadata_prop_type("done", "true"), "checkbox");
    assert_eq!(infer_metadata_prop_type("done", "FALSE"), "checkbox");
    assert_eq!(infer_metadata_prop_type("site", "https://example.dev"), "url");
    assert_eq!(infer_metadata_prop_type("due", "2026-01-01"), "date");
    assert_eq!(infer_metadata_prop_type("count", "42"), "number");
    assert_eq!(infer_metadata_prop_type("ratio", "4.5"), "number");
    assert_eq!(infer_metadata_prop_type("name", "hello world"), "text");
    assert_eq!(infer_metadata_prop_type("name", ""), "text");
    // numeric-looking values under id-like keys are identifiers, not numbers
    assert_eq!(infer_metadata_prop_type("user_id", "42"), "text");
}

fn unique_temp_dir(label: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "lumina_core_scan_test_{}_{}_{}",
        label,
        std::process::id(),
        nanos
    ))
}

#[test]
fn scan_vault_reads_markdown_and_text_notes() {
    let root = unique_temp_dir("vault");
    let sub = root.join("sub");
    let hidden = root.join(".hidden");
    fs::create_dir_all(&sub).unwrap();
    fs::create_dir_all(&hidden).unwrap();
    fs::write(root.join("alpha.md"), "# Alpha Title\n\nbody linking [[Beta]]\n").unwrap();
    fs::write(sub.join("beta.txt"), "plain text beta\n").unwrap();
    fs::write(root.join("ignored.dat"), "not a note").unwrap();
    fs::write(hidden.join("secret.md"), "# Secret\n").unwrap();

    let result = scan_vault_impl(root.to_str().unwrap(), 1024 * 1024);

    // .dat is ignored and dot-directories are skipped
    assert_eq!(result.total_scanned, 2);
    assert_eq!(result.notes.len(), 2);
    assert!(result.folders.iter().any(|f| f == "sub"));

    let alpha = result
        .notes
        .iter()
        .find(|n| n.relative_path == "alpha.md")
        .expect("alpha.md should be scanned");
    assert_eq!(alpha.title, "Alpha Title");
    assert_eq!(alpha.ext, ".md");
    assert_eq!(alpha.note_type, "snippet");
    assert_eq!(alpha.language, "markdown");
    assert_eq!(alpha.folder_id, "");
    assert!(alpha.wikilinks.iter().any(|w| w == "Beta"));

    let beta = result
        .notes
        .iter()
        .find(|n| n.relative_path == "sub/beta.txt")
        .expect("sub/beta.txt should be scanned");
    assert_eq!(beta.ext, ".txt");
    assert_eq!(beta.folder_id, "sub");

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn scan_vault_returns_empty_result_for_missing_directories() {
    let missing = unique_temp_dir("missing");
    let result = scan_vault_impl(missing.to_str().unwrap(), 1024);
    assert_eq!(result.total_scanned, 0);
    assert!(result.notes.is_empty());
    assert!(result.folders.is_empty());
}
