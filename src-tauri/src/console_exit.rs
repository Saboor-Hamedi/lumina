//! Let the development console request a normal Tauri shutdown on Ctrl+C.
use std::sync::OnceLock;
use tauri::AppHandle;
use windows::Win32::System::Console::{CTRL_C_EVENT, SetConsoleCtrlHandler};
use windows::core::BOOL;

static APP: OnceLock<AppHandle> = OnceLock::new();

unsafe extern "system" fn handle_console_event(event: u32) -> BOOL {
    if event == CTRL_C_EVENT {
        if let Some(app) = APP.get() {
            app.exit(0);
            return BOOL(1);
        }
    }
    BOOL(0)
}

pub fn install(app: AppHandle) {
    let _ = APP.set(app);
    // A GUI launch may not have a console attached.
    let _ = unsafe { SetConsoleCtrlHandler(Some(handle_console_event), true) };
}
