# Telegram Bot Integration

Lumina Desktop includes a built-in, private **Telegram Bot** so you can chat with your workspace, create/read/edit notes, generate native `.canvas` diagrams, search and download files from your PC, control the Lumina UI, and receive scheduled reminders or daily digests directly from your phone.

Configure it in **Settings → Bot** (`src/renderer/src/features/Settings/SettingBot.tsx`).

---

## How It Works

- **Free long-polling (no server or webhook required)**: Lumina connects directly to `https://api.telegram.org` via `getUpdates` (`allowed_updates: ['message', 'callback_query']`) while the desktop app is open.
- **Headless runner**: `BotRunner.tsx` mounts in `App.tsx` and automatically starts/stops polling based on `settings.telegramBot.enabled` and `settings.telegramBot.token`.
- **Encrypted token at rest**: The bot token is persisted in `app_config.json` under `settings.telegramBot.token` (never `localStorage`) and automatically encrypted/decrypted at rest by `lumina_core::secrets` using authenticated `enc:v1:` encryption. Legacy plaintext tokens pass through on load and are encrypted on the next save.
- **Privacy lock (Allowed User IDs)**: Restrict access by entering comma-separated numeric Telegram User IDs. Send `/id` to your bot to find yours. Unauthorized senders are blocked and logged.
- **Important limitation**: Because polling runs inside the desktop app, the bot is only online while Lumina is open and your PC is awake.

---

## Architecture & File Map

| File | Responsibility |
| :--- | :--- |
| `src/renderer/src/features/bot/botTypes.ts` | `TelegramBotSettings`, `DEFAULT_TELEGRAM_BOT_SETTINGS`, `BotReminder`, `TelegramUpdate`, `TelegramCallbackQuery`, `TelegramInlineKeyboardMarkup`. |
| `src/renderer/src/features/bot/telegramApi.ts` | Bot API HTTP helpers (`getMe`, `getUpdates`, `sendMessage`, `editMessageText`, `answerCallbackQuery`, `sendChatAction`, `sendDocument`), allowlist parsing, rich `markdownToTelegramHtml()`, and code-fence-safe `splitMessageForTelegram()`. |
| `src/renderer/src/features/bot/botStore.ts` | Zustand runtime store (`status`, `botUsername`, `botName`, `lastError`, capped 40-entry `logs`). |
| `src/renderer/src/features/bot/botScheduler.ts` | Pure reminder & digest helpers (`parseWhenExpression`, `parseReminderCommand`, `getDueReminders`, `isDailyDigestDue`, `buildDailyDigestText`). |
| `src/renderer/src/features/bot/botMedia.ts` | Media & diagram preview helpers (`extractImagePathsFromMarkdown`, `extractMermaidBlocksFromMarkdown`, `upsertMermaidBlockInMarkdown`, `resolveVaultAssetPath`, `rasterizeSvgToPngBytes`). |
| `src/renderer/src/features/bot/botTools.ts` | `BOT_TOOLS` function definitions (20 tools), `executeBotTool()`, and the 5-minute `pendingActions` confirmation queue for destructive actions. |
| `src/renderer/src/features/bot/botService.ts` | Long-polling loop, retry backoff, shared multi-provider `runToolCallingLoop()`, slash command router, `callback_query` handler, live vault context builder (reads `drafts[id]` first), and 30-second proactive scheduler tick. |
| `src/renderer/src/features/bot/BotRunner.tsx` | Headless React component mounted in `App.tsx` that starts/stops the bot automatically. |
| `src/renderer/src/features/Settings/SettingBot.tsx` | **Settings → Bot** UI (status badge, enable toggle, encrypted token input, Allowed User IDs, AI Replies toggle, Daily Digest toggle + time picker, Test Connection, Connect Now / Stop Bot, command reference, Activity Log). |
| `src-tauri/src/commands/local_fs.rs` | `local_read_file_base64(path)` command (25 MB upload cap, `is_blocked_secret_path()` security denylist, zero extra Rust crates). |
| `crates/lumina_core/src/secrets.rs` | Encrypts/decrypts `telegramBot.token` with `enc:v1:` authenticated encryption. |

---

## Slash Commands

| Command | Description |
| :--- | :--- |
| `/start` or `/help` | Show available commands and AI reply status. |
| `/ping` | Check if Lumina is online (`Pong! Lumina is online.`). |
| `/status` | Show online status, active AI provider, AI Replies state, active reminder count, and Daily Digest schedule. |
| `/id` | Print your numeric Telegram User ID for the privacy lock. |
| `/note <text>` | Save a quick Markdown note straight into your workspace. |
| `/search <query>` | Search note titles, folders, and live draft content (top 8 matches). |
| `/remind <when> <msg>` | Schedule a reminder — supports `10m`, `2h`, `3d`, `in 15 min`, `09:00`, and `daily 09:00`. |
| `/reminders` | List all active scheduled reminders with IDs and timestamps. |
| `/digest` | Send today's workspace digest (total notes, updated in last 24h, upcoming reminders) immediately. |
| `/clear` | Reset per-chat conversation history and sticky matched note context. |

Any other message is sent to your active AI provider (when **AI Replies** is enabled) with full live workspace context and tool calling.

---

## Available AI Tools (`BOT_TOOLS`)

The bot runs a shared **6-step tool-calling loop** (`runToolCallingLoop()`) across **all** supported providers:
- **Lumina AI (`deepseek`)** — routed through `getLuminaProChatUrl()` with `buildLuminaProAuthHeaders()` and automatic 401/402 session refresh retry.
- **OpenAI (`openai`)** — `https://api.openai.com/v1/chat/completions`
- **OpenRouter (`openrouter`)** — `https://openrouter.ai/api/v1/chat/completions`
- **Ollama (`ollama`)** — `/api/chat` (supports object `arguments` as well as JSON strings)

If a model rejects `tools` with HTTP 400, the loop automatically retries once as plain chat without tools.

| Tool | What It Does |
| :--- | :--- |
| `list_notes(folder?)` | Lists notes, folders, and file types (`note` or `canvas`). |
| `read_note(title)` | Reads live content (`drafts[id]` first, then saved `code`) up to 10,000 chars. |
| `create_note(title, content, folder?)` | Creates a new Markdown note and emits `ai-saved-note` / `ai-saved-snippet`. |
| `update_note(title, content)` | Replaces an existing note's content in both disk storage and `drafts[id]`. |
| `clear_note(title)` | Empties an existing note (**requires confirmation** when triggered from Telegram). |
| `rename_note(oldTitle, newTitle)` | Renames a note and syncs live drafts. |
| `move_note(title, folder)` | Moves a note into another folder (or root when empty). |
| `delete_note(title)` | Deletes a note and cleans up its draft entry (**requires confirmation** when triggered from Telegram). |
| `open_note(title)` | Opens the matching note inside the Lumina Editor window. |
| `create_diagram(title, content, folder?, embedInNote?, openInApp?)` | Creates a real native `.canvas` diagram using `buildCanvasSceneFromText()`. Optionally embeds `![[Title.canvas]]` into an existing Markdown note. |
| `update_diagram(title, content, mode?, openInApp?)` | Updates an existing `.canvas` diagram (`replace` or `append`) **or** replaces/appends a fenced ```` ```mermaid ```` block directly inside an existing Markdown note. |
| `send_diagram_preview(title, caption?, theme?)` | Renders an existing `.canvas` diagram (via `exportToSvgString`) or in-note Mermaid block to PNG (`rasterizeSvgToPngBytes`) and sends it straight to Telegram via `sendPhoto`. |
| `send_note_images(title, query?, limit?)` | Extracts embedded note images (`.lumina/assets/...` or `![[image.png]]`), reads them from disk, and sends them as inline Telegram photo previews via `sendPhoto`. |
| `toggle_sidebar(side, open)` | Opens or closes the `left` (File Explorer) or `right` (AI dock) sidebar. |
| `toggle_zen_mode(enabled)` | Enters or exits Zen Mode. |
| `search_pc_files(query, root?)` | Searches local drives/folders via `local_list_drives` + `local_search_files`. |
| `send_pc_file(path, caption?)` | Uploads a local file (up to 25 MB, blocked secret paths excluded) directly into Telegram — uses `sendPhoto` for images so Telegram renders inline previews, and `sendDocument` for PDFs/docs/other files. |
| `schedule_reminder(message, when, recurrence?)` | Schedules a one-time or daily reminder persisted in `app_config.json`. |
| `list_reminders()` | Lists all active scheduled reminders. |
| `cancel_reminder(query)` | Cancels reminders matching an ID or message keyword. |

---

## Safety Confirmations for Destructive Actions

When the AI calls `delete_note` or `clear_note` during a Telegram chat:
1. `executeBotTool` validates the note exists and queues a `PendingBotAction` (expires after **5 minutes**) instead of executing immediately.
2. Lumina sends a Telegram prompt with **inline keyboard buttons**:
   - `✅ Yes, delete` / `✅ Yes, clear` (`callback_data: "confirm:<id>"`)
   - `❌ Cancel` (`callback_data: "cancel:<id>"`)
3. Tapping a button triggers a `callback_query` (still checked against `allowedUserIds`), executes or cancels the action, answers the callback, and edits the message to remove the buttons.
4. Plain-text `yes`/`confirm` or `no`/`cancel` replies also work as a fallback when a pending action exists for that chat.

---

## Proactive Reminders & Daily Workspace Digest

- A lightweight **30-second timer** inside `startTelegramBot()` checks:
  - **Reminders (`settings.telegramBot.reminders`)**: One-time reminders fire once and are removed. Daily reminders fire once per local date (`YYYY-MM-DD`, tracked via `lastFiredDate`) and roll forward to the next day.
  - **Daily Digest (`dailyDigestEnabled`, `dailyDigestTime`, `lastDigestDate`)**: Automatically captures `dailyDigestChatId` from your first authorized message. Sends a summary of total notes, notes updated in the last 24 hours, and upcoming reminders once per day.
- All reminder and digest state is persisted in **`app_config.json`** (never `localStorage`).

---

## Rich Markdown Rendering & Safe Splitting

- `markdownToTelegramHtml()` converts Markdown into Telegram-safe HTML (`parse_mode: 'HTML'` with automatic plain-text fallback on parse errors):
  - Bold (`**`/`__`), italic (`*`/`_`), strikethrough (`~~`), headings (`#` → bold), bullet lists (`•`).
  - Inline code (`` ` ``) and fenced code blocks (```` ``` ```` → `<pre>`).
  - **Tables** → aligned monospace `<pre>` blocks.
  - **Blockquotes** (`>`) → `<blockquote>`.
  - **Safe links** (`[label](url)`) → `<a href="...">` (only `http://`, `https://`, and `mailto:`; unsafe `javascript:` links are ignored).
- `splitMessageForTelegram()` splits responses longer than 4,000 characters on line/word boundaries and **closes/reopens triple-backtick code fences** across chunk boundaries so formatting never breaks mid-block.

---

## Known Limitations

- Requires Lumina Desktop to stay open (not yet hosted on an external 24/7 cloud runner).
- Empty **Allowed User IDs** permits any Telegram user who finds the bot username — always set your numeric ID for privacy.
- File uploads from PC are capped at **25 MB**, and secret/credential files are blocked by `is_blocked_secret_path()`.
- Incoming attachments (photos, voice notes, PDFs sent *from* Telegram *to* Lumina) are not yet processed; only text messages and inline button callbacks are handled.
- Per-chat conversation history (`chatHistoryMap`) and `lastUpdateOffset` live in memory and reset on app restart.

---

## Unit Tests & Verification

- `test/renderer/src/features/bot/telegramApi.test.ts` — allowlist, fence-safe chunking, rich Markdown HTML, unsafe-link blocking, `getMe`/`sendMessage` payloads.
- `test/renderer/src/features/bot/botTools.test.ts` — live draft reads, update/clear/rename/move/delete, native `.canvas` creation, destructive confirmation queue, reminder CRUD.
- `test/renderer/src/features/bot/botScheduler.test.ts` — relative/clock/daily parsing, one-time vs. daily rollover, daily digest timing & deduplication, digest formatting.
- `crates/lumina_core/src/secrets.rs` — authenticated `enc:v1:` encrypt/decrypt roundtrip for `telegramBot.token`.
