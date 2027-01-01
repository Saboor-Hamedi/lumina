# Telegram Bot Integration

Brinsharp includes a built-in, private **Telegram Bot** so you can message your workspace from your phone, create or edit notes, generate diagrams, search and retrieve files, control the app, and receive scheduled reminders or daily digests.

Set it up in **Settings -> Bot**.

---

## How It Works

- **No server setup required**: Brinsharp connects directly to Telegram while the desktop app is open.
- **Automatic start and stop**: Once enabled with your bot token, Brinsharp starts and stops the connection automatically when you toggle it on or off.
- **Protected bot token**: Your bot token is saved securely and encrypted on your device.
- **Private access (Allowed User IDs)**: Restrict the bot to your own account by adding your numeric Telegram User ID (send `/id` to your bot to see it). Anyone not on your list is blocked.
- **Desktop app required**: Because the bot runs directly from your computer, it stays online while Brinsharp is open and your computer is awake.

---

## Quick Setup

1. Open Telegram, search for **@BotFather**, and run `/newbot` to create a private bot and get your bot token.
2. Open Brinsharp and go to **Settings -> Bot**.
3. Paste your bot token, click **Test Connection**, and turn the bot on.
4. Send `/id` to your bot in Telegram, then paste your numeric ID into **Allowed User IDs** so only you can use it.
5. Enable **AI Replies** if you want to chat with your workspace assistant through Telegram, and optionally turn on **Daily Digest** with your preferred time.

---

## Slash Commands

| Command | What It Does |
| :--- | :--- |
| `/start` or `/help` | Shows available commands and whether AI replies are enabled. |
| `/ping` | Checks whether Brinsharp is online and responding. |
| `/status` | Shows online status, active AI provider, AI reply state, active reminders, and your Daily Digest schedule. |
| `/id` | Displays your numeric Telegram User ID for the privacy allowlist. |
| `/note <text>` | Saves a quick note directly into your workspace. |
| `/search <query>` | Searches your note titles, folders, and current drafts. |
| `/remind <when> <msg>` | Schedules a reminder (supports times like `10m`, `2h`, `3d`, `in 15 min`, `09:00`, and `daily 09:00`). |
| `/reminders` | Lists all active scheduled reminders. |
| `/digest` | Sends today's workspace summary right away (total notes, recent updates, and upcoming reminders). |
| `/clear` | Clears the current Telegram chat history and starts fresh. |

Any regular message (without a slash) is sent to your active AI provider when **AI Replies** is enabled, using your live workspace notes for context.

---

## What You Can Ask the Bot to Do

When **AI Replies** is turned on, you can chat naturally with your bot to manage your workspace:

- **Read and browse notes**: List notes in your workspace or in a specific folder, search for topics, and read note contents (including unsaved drafts).
- **Create and organize notes**: Create new notes, update existing ones, rename notes, move them between folders, clear a note, or delete a note.
- **Open notes in Brinsharp**: Ask the bot to open any note right in the Brinsharp editor on your computer.
- **Create and preview diagrams**: Generate new Canvas boards or update existing diagrams and Mermaid charts, and send a preview image back to your Telegram chat.
- **Retrieve images and files**: Pull embedded images from a note, search files on your computer, and have photos or documents (up to 25 MB) sent straight to your Telegram chat. Sensitive system and credential files are automatically protected and never shared.
- **Control the workspace**: Open or close sidebars or toggle Zen Mode remotely.
- **Manage reminders**: Create one-time or recurring daily reminders, check upcoming reminders, or cancel them by keyword.

---

## Safety Confirmations for Destructive Actions

Deleting or clearing a note from Telegram never happens without your approval:

1. When you ask the bot to delete or clear a note, Brinsharp pauses and sends a confirmation prompt with **Yes, delete / Yes, clear** and **Cancel** buttons.
2. Tap a button (or reply `yes` / `no`) within **5 minutes** to confirm or cancel.
3. Once you respond, Brinsharp completes or cancels the request and updates the message.

---

## Reminders & Daily Workspace Digest

- **One-time and daily reminders**: One-time reminders notify you once and clear automatically. Daily reminders repeat once each day at your chosen time.
- **Daily Digest**: Turn on **Daily Digest** and pick a time in **Settings -> Bot**. Brinsharp sends a daily summary of your total notes, notes updated in the last 24 hours, and upcoming reminders.

---

## Formatting & Long Replies

Replies from your workspace keep their formatting in Telegram, including bold, italics, headings, lists, blockquotes, tables, code blocks, and safe links. Long replies are automatically split into clean parts so formatting and code blocks stay intact.

---

## Things to Keep in Mind

- Brinsharp needs to remain open on your computer for the bot to stay online.
- Always add your numeric Telegram ID to **Allowed User IDs** so strangers cannot message your bot.
- File uploads from your computer are limited to **25 MB**, and sensitive credential files are always blocked.
- The bot currently responds to text messages and button taps; incoming voice notes or file uploads from Telegram to Brinsharp are not yet supported.
- Chat history with the bot resets when Brinsharp restarts.
