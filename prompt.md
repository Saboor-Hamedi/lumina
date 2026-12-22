# Lumina 24/7 Bot Roadmap

Goal: Turn Lumina (Tauri v2 + Rust + local `.md`/`.canvas` vault + Supabase) into an always-on assistant that works seamlessly in the background and even when the PC is off.

## 1. Local 24/7 Bot (PC On — Simplest & Most Private)

- **System Tray + Hide-to-Tray (`tauri::tray`)**: Clicking `×` hides the window to the system tray instead of quitting so the Rust backend keeps running silently in the background.
- **Rust Background Scheduler (`tokio::time`)**: Run lightweight scheduled tasks directly inside `src-tauri`:
  - Watch the vault folder (`notify` crate) and auto-summarize, tag, or link newly added notes and PDFs.
  - Morning briefing job: scan yesterday's notes/PDFs and generate a clean daily digest `.md` note automatically.
  - Reminder checks and native desktop notifications (`tauri-plugin-notification`).
- **Auto-start on Boot (`tauri-plugin-autostart`)**: Launch Lumina silently into the tray when the computer starts.

## 2. True 24/7 Cloud Bot (PC Off)

- **Supabase Edge Functions + `pg_cron`**: Schedule recurring AI jobs, feed/email digests, and webhook handlers 24/7 using the existing Supabase backend.
- **Messaging Bridge (Telegram / Discord / WhatsApp)**: Connect a bot webhook to a Supabase Edge Function so you can message Lumina from your phone anytime (e.g., *"save this idea"*, *"translate X"*, *"summarize my last note"*).
- **Offline Sync Queue**: Store incoming bot captures in Supabase while the desktop is asleep; when Lumina opens, sync them straight into the local vault as plain `.md` files.

## 3. Recommended Phase-1 Automations

1. Auto-summarize newly dropped PDFs into linked `.md` notes.
2. Automatic daily morning digest note.
3. Optional Telegram bot webhook for instant mobile-to-vault note capture.
