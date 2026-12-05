npm run dev
npm notice run lumina@3.3.5 dev
npm notice run tauri dev
     Running BeforeDevCommand (`npm run dev:renderer`)
npm notice run lumina@3.3.5 dev:renderer
npm notice run vite

  VITE v7.3.6  ready in 1397 ms

  ➜  Local:   http://localhost:5173/
  ➜  Network: use --host to expose
     Running DevCommand (`cargo  run --no-default-features --color always --`)
        Info Watching B:\electron\lumina\src-tauri for changes...
        Info Watching B:\electron\lumina\crates\lumina_core for changes...
   Compiling app v3.3.5 (B:\electron\lumina\src-tauri)
error[E0432]: unresolved import `webview2_com::Microsoft::Web::WebView2::Win32::EventRegistrationToken`
   --> src-tauri\src\commands\browser.rs:323:9
    |
323 |     use webview2_com::Microsoft::Web::WebView2::Win32::EventRegistrationToken;
    |         ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ no `EventRegistrationToken` in `Microsoft::Web::WebView2::Win32`

For more information about this error, try `rustc --explain E0432`.
error: could not compile `app` (lib) due to 1 previous error
