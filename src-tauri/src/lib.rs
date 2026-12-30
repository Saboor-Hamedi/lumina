mod commands;
mod export;
#[cfg(all(target_os = "windows", debug_assertions))]
mod console_exit;
pub mod mcp;

pub use commands::*;
pub use export::*;
pub use mcp::*;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    static BLUR_TRIM_EPOCH: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    #[cfg(target_os = "windows")]
    static LAST_MAIN_W: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);
    #[cfg(target_os = "windows")]
    static LAST_MAIN_H: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);

    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default().build())
        .on_window_event(|window, event| {
            if window.label() == "main" {
                use tauri::Manager;
                match event {
                    tauri::WindowEvent::Resized(size) => {
                        if size.width > 0 && size.height > 0 {
                            #[cfg(target_os = "windows")]
                            {
                                use std::sync::atomic::Ordering;
                                use webview2_com::Microsoft::Web::WebView2::Win32::{
                                    ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
                                };
                                use windows::core::Interface;
                                LAST_MAIN_W.store(size.width as i32, Ordering::Relaxed);
                                LAST_MAIN_H.store(size.height as i32, Ordering::Relaxed);
                                if let Some(wv) = window.app_handle().get_webview_window("main") {
                                    let _ = wv.with_webview(|webview| unsafe {
                                        if let Ok(core) = webview.controller().CoreWebView2() {
                                            if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                                                let _ = core19.SetMemoryUsageTargetLevel(
                                                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
                                                );
                                            }
                                        }
                                    });
                                }
                            }
                        } else {
                            // On Windows minimize (SIZE_MINIMIZED -> 0x0), wry shrinks the WebView2
                            // controller to 0x0, causing a 1-frame blank + top-left corner flash on
                            // taskbar restore. Keep the controller at its last non-minimized bounds
                            // while minimized so the full DirectComposition surface is intact on restore.
                            #[cfg(target_os = "windows")]
                            {
                                use std::sync::atomic::Ordering;
                                use windows::Win32::Foundation::RECT;
                                let w = LAST_MAIN_W.load(Ordering::Relaxed);
                                let h = LAST_MAIN_H.load(Ordering::Relaxed);
                                if w > 0 && h > 0 {
                                    if let Some(wv) = window.app_handle().get_webview_window("main") {
                                        let _ = wv.with_webview(move |webview| unsafe {
                                            let _ = webview.controller().SetBounds(RECT {
                                                left: 0,
                                                top: 0,
                                                right: w,
                                                bottom: h,
                                            });
                                        });
                                    }
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            #[cfg(target_os = "windows")]
            if let tauri::WindowEvent::Focused(focused) = event {
                use std::sync::atomic::Ordering;
                use tauri::Manager;
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
                };
                use windows::core::Interface;

                let epoch = BLUR_TRIM_EPOCH.fetch_add(1, Ordering::SeqCst) + 1;
                let app_handle = window.app_handle().clone();
                let label = window.label().to_string();

                if *focused {
                    if let Some(wv) = app_handle.get_webview_window(&label) {
                        let _ = wv.with_webview(|webview| unsafe {
                            if let Ok(core) = webview.controller().CoreWebView2() {
                                if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                                    let _ = core19.SetMemoryUsageTargetLevel(
                                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
                                    );
                                }
                            }
                        });
                    }
                } else {
                    // Wait 60s before trimming WebView2 GPU/image caches so quick taskbar minimize/restore
                    // or alt-tab never evicts backdrop/frame compositor tiles and flashes blank.
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_secs(60));
                        if BLUR_TRIM_EPOCH.load(Ordering::SeqCst) == epoch {
                            if let Some(wv) = app_handle.get_webview_window(&label) {
                                let _ = wv.with_webview(|webview| unsafe {
                                    if let Ok(core) = webview.controller().CoreWebView2() {
                                        if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                                            let _ = core19.SetMemoryUsageTargetLevel(
                                                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
                                            );
                                        }
                                    }
                                });
                            }
                        }
                    });
                }
            }
            #[cfg(not(target_os = "windows"))]
            let _ = (window, event);
        })
        .setup(|app| {
            #[cfg(all(target_os = "windows", debug_assertions))]
            console_exit::install(app.handle().clone());
            #[cfg(target_os = "windows")]
            {
                use tauri::Manager;
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2Settings3, ICoreWebView2Settings5,
                    COREWEBVIEW2_PERMISSION_KIND_CAMERA,
                    COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                    COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                };
                use webview2_com::PermissionRequestedEventHandler;
                use windows::core::{Interface, PWSTR};

                for window in app.webview_windows().values() {
                    if window.label() == "main" {
                        if let Ok(sz) = window.inner_size() {
                            if sz.width > 0 && sz.height > 0 {
                                use std::sync::atomic::Ordering;
                                LAST_MAIN_W.store(sz.width as i32, Ordering::Relaxed);
                                LAST_MAIN_H.store(sz.height as i32, Ordering::Relaxed);
                            }
                        }
                    }
                    let _ = window.with_webview(|webview| unsafe {
                        if let Ok(core) = webview.controller().CoreWebView2() {
                            // Auto-approve trusted local Lumina origins for mic/media permissions
                            // so WebView2 never interrupts with raw localhost/tauri.localhost prompts.
                            let mut perm_token: i64 = 0;
                            let perm_handler = PermissionRequestedEventHandler::create(Box::new(
                                |_webview, args| {
                                    if let Some(args) = args {
                                        let mut uri_pwstr = PWSTR::null();
                                        let uri_str = if args.Uri(&mut uri_pwstr).is_ok() {
                                            webview2_com::take_pwstr(uri_pwstr)
                                        } else {
                                            String::new()
                                        };
                                        let is_lumina_origin = uri_str.starts_with("http://localhost:")
                                            || uri_str.starts_with("http://tauri.localhost")
                                            || uri_str.starts_with("https://tauri.localhost")
                                            || uri_str.starts_with("tauri://");

                                        let mut kind = Default::default();
                                        if is_lumina_origin && args.PermissionKind(&mut kind).is_ok() {
                                            if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE
                                                || kind == COREWEBVIEW2_PERMISSION_KIND_CAMERA
                                            {
                                                let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                                            }
                                        }
                                    }
                                    Ok(())
                                },
                            ));
                            let _ = core.add_PermissionRequested(&perm_handler, &mut perm_token);

                            if let Ok(settings) = core.Settings() {
                                // Disable WebView2's native browser right-click menu (Reload/Inspect/Print)
                                let _ = settings.SetAreDefaultContextMenusEnabled(false);
                                // Disable WebView2's built-in browser accelerators (Ctrl+P Print,
                                // Ctrl+R/F5 Reload, Ctrl+F Find, Alt+Left/Right navigation, etc.)
                                // so app shortcuts and Alt modifier combos reach the DOM on the
                                // first keypress without being intercepted by WebView2 chrome.
                                if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
                                    let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
                                }
                                // wry disables IsPinchZoomEnabled when zoom_hotkeys_enabled is false,
                                // which blocks Windows Precision Touchpad pinch gestures from
                                // synthesizing DOM wheel (ctrlKey: true) events. Re-enable pinch
                                // gesture delivery while keeping IsZoomControlEnabled(false) so
                                // Ctrl+Plus/Minus/0 and Ctrl+Wheel never browser-zoom app chrome.
                                if let Ok(settings5) = settings.cast::<ICoreWebView2Settings5>() {
                                    let _ = settings5.SetIsPinchZoomEnabled(true);
                                }
                            }
                        }
                    });
                }
            }
            #[cfg(target_os = "macos")]
            {
                use tauri::Manager;
                for window in app.webview_windows().values() {
                    let _ = window.set_decorations(true);
                }
            }
            commands::start_workspace_watcher(app.handle().clone());
            commands::start_live_voice_hotkey(app.handle().clone());
            std::thread::spawn(|| {
                let ws = commands::resolve_workspace_path();
                mcp::server::sync_connected_host_apps_workspace(&ws);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_core_version,
            scan_workspace,
            get_snippets,
            read_snippet,
            save_snippet,
            delete_snippet,
            create_folder,
            rename_folder,
            move_file,
            move_files,
            copy_file,
            copy_folder,
            delete_folder,
            bulk_delete,
            select_workspace,
            get_recent_workspaces,
            switch_workspace,
            remove_recent_workspace,
            open_file_dialog,
            pick_import_files_dialog,
            import_external_paths,
            save_image_from_path,
            download_telegram_asset,
            download_remote_image_asset,
            clean_orphans,
            list_workspace_files,
            build_workspace_zip_bytes,
            cancel_backup,
            open_path_in_os,
            reveal_path_in_os,
            export_pick_save_path,
            export_pick_directory,
            export_unique_path,
            export_write_file,
            export_write_markdown_bundle,
            export_write_zip,
            export_render_pdf,
            pick_recording_save_path,
            write_recording_chunk,
            start_recording_draft,
            append_recording_draft_chunk,
            finalize_recording_draft,
            list_recoverable_recordings,
            save_recording_draft_to_path,
            discard_recording_draft,
            read_recording_draft_preview,
            check_ffmpeg_available,
            export_short_with_ffmpeg,
            export_enhanced_recording,
            save_workspace_image,
            read_asset_bytes,
            get_setting,
            save_setting,
            save_settings,
            set_window_opacity,
            load_memory,
            save_memory,
            search_notes,
            search_workspace,
            build_graph_data,
            build_rich_graph_data,
            read_file_string,
            write_file_string,
            delete_file,
            terminal_get_shells,
            terminal_spawn,
            pty_write_tauri,
            pty_resize_tauri,
            pty_kill_tauri,
            login_with_google,
            get_google_user,
            logout_from_google,
            get_google_access_token,
            pick_email_attachments,
            get_github_releases,
            download_app_update,
            cancel_app_update,
            install_app_update,
            fetch_link_metadata,
            fetch_x_post_images,
            fetch_post_media,
            save_demo_site,
            write_demo_site_file,
            get_demo_site_preview_url,
            read_demo_site_files,
            open_demo_site_folder,
            local_list_drives,
            local_list_dir,
            local_search_files,
            local_read_file,
            local_read_file_base64,
            local_open_file,
            local_reveal_in_folder,
            web_search,
            pdf_index_file,
            pdf_get_pending_chunks,
            pdf_save_embeddings,
            pdf_search,
            pdf_get_status,
            pdf_list_documents,
            pdf_get_stats,
            pdf_remove_document,
            pdf_prune_missing,
            metadata_get,
            metadata_upsert,
            metadata_delete,
            metadata_clear_note,
            metadata_reorder,
            metadata_get_layout,
            metadata_set_layout,
            toggle_live_voice_window,
            hide_live_voice_window,
            handle_live_voice_space,
            set_inline_live_voice_active,
            is_spotlight_visible,
            pause_live_voice_hotkey,
            resume_live_voice_hotkey,
            sync_live_voice_hotkey,
            hex_voice_status,
            hex_voice_install,
            hex_voice_uninstall,
            hex_voice_transcribe,
            mcp_get_config,
            mcp_save_config,
            mcp_get_server_snippet,
            mcp_list_host_apps,
            mcp_install_host_app,
            mcp_uninstall_host_app,
            mcp_open_host_app_dir,
            create_gif_from_assets,
            openrouter_oauth_login,
            openrouter_oauth_cancel
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
