npm run dev
npm notice run lumina@4.0.3 dev
npm notice run tauri dev
Running BeforeDevCommand (`npm run dev:renderer`)
npm notice run lumina@4.0.3 dev:renderer
npm notice run vite

VITE v7.3.6 ready in 2176 ms

➜ Local: http://localhost:5173/
➜ Network: use --host to expose
Warn Waiting for your frontend dev server to start on http://localhost:5173/...
Running DevCommand (`cargo  run --no-default-features --color always --`)
Info Watching B:\electron\lumina\src-tauri for changes...
Info Watching B:\electron\lumina\crates\lumina_core for changes...
Compiling app v4.0.3 (B:\electron\lumina\src-tauri)
error: failed to run custom build command for `app v4.0.3 (B:\electron\lumina\src-tauri)`

Caused by:
process didn't exit successfully: `B:\electron\lumina\target\debug\build\app-01dc44b84dd8ed07\build-script-build` (exit code: 1)
--- stdout
cargo:rerun-if-env-changed=GOOGLE_CLIENT_SECRET
cargo:rerun-if-env-changed=VITE_GOOGLE_CLIENT_SECRET
cargo:rerun-if-changed=icons/icon.ico
cargo:rerun-if-changed=icons/32x32.png
cargo:rerun-if-changed=B:\electron\lumina\.env
cargo:rerun-if-changed=B:\electron\lumina\.env.local
cargo:rerun-if-env-changed=TAURI_CONFIG
cargo:rustc-check-cfg=cfg(desktop)
cargo:rustc-cfg=desktop
cargo:rustc-check-cfg=cfg(mobile)
cargo:rerun-if-changed=B:\electron\lumina\src-tauri\tauri.conf.json
cargo:rustc-env=TAURI_ANDROID_PACKAGE_NAME_APP_NAME=app
cargo:rustc-env=TAURI_ANDROID_PACKAGE_NAME_PREFIX=com_lumina
cargo:rustc-check-cfg=cfg(dev)
cargo:rustc-cfg=dev
cargo:PERMISSION_FILES_PATH=B:\electron\lumina\target\debug\build\app-19b70bf86006139e\out\app-manifest\__app__-permission-files
cargo:rerun-if-changed=B:\electron\lumina\src-tauri\capabilities
cargo:rerun-if-env-changed=REMOVE_UNUSED_COMMANDS
cargo:rustc-env=TAURI_ENV_TARGET_TRIPLE=x86_64-pc-windows-gnu
package.metadata does not exist
cargo:rustc-link-arg-bins=B:\electron\lumina\target\debug\build\app-19b70bf86006139e\out\libresource.a
The process cannot access the file because it is being used by another process. (os error 32)

--- stderr
Final verdict: crate has binaries: true
