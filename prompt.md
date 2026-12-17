warning: unused import: `AtomicU32`
  --> src-tauri/src/commands/live_voice.rs:14:37
   |
14 | use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
   |                                     ^^^^^^^^^
   |
   = note: `#[warn(unused_imports)]` (part of `#[warn(unused)]`) on by default
warning: function `apply_windows_child_bounds_and_zorder` is never used
   --> src-tauri/src/commands/browser.rs:237:4
    |
237 | fn apply_windows_child_bounds_and_zorder(
    |    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
    |
    = note: `#[warn(dead_code)]` (part of `#[warn(unused)]`) on by default
warning: function `resolve_spotlight_shortcut_string` is never used
  --> src-tauri/src/commands/live_voice.rs:41:4
   |
41 | fn resolve_spotlight_shortcut_string() -> String {
   |    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^


   warning: function `apply_windows_child_bounds_and_zorder` is never used
   --> src-tauri/src/commands/browser.rs:237:4
    |
237 | fn apply_windows_child_bounds_and_zorder(
    |    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
    |
    = note: `#[warn(dead_code)]` (part of `#[warn(unused)]`) on by default
warning: function `resolve_spotlight_shortcut_string` is never used
  --> src-tauri/src/commands/live_voice.rs:41:4
   |
41 | fn resolve_spotlight_shortcut_string() -> String {
   |    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
warning: `app` (lib) generated 3 warnings (run `cargo fix --lib -p app` to apply 1 suggestion)
    Finished `release` profile [optimized] target(s) in 8m 33s
