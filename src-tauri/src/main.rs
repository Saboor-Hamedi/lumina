// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  let args: Vec<String> = std::env::args().collect();
  if args.iter().any(|a| a == "--mcp") {
    let opts = app_lib::mcp::server::McpServerOptions::from_args(&args[1..]);
    app_lib::mcp::server::run_stdio_server(opts);
    return;
  }
  app_lib::run();
}
