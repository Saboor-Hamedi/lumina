# Troubleshooting & Common Issues

If something does not behave as expected in Brinsharp, these quick checks resolve the most common issues.

---

## 1. Workspace Not Loading or Showing Empty

- **Check your workspace folder**: Click the Workspace Switcher in the Title Bar to confirm the right folder is selected.
- **OneDrive or cloud-synced Documents folders**: On Windows, your `Documents` folder may live inside OneDrive. Make sure your workspace folder is set to "Always keep on this device" so files are available offline.
- **Restart cleanly**: Quit Brinsharp (`Ctrl + Q`) and reopen it so the workspace refreshes.

---

## 2. AI Assistant Cannot Connect

- **Check your internet connection**: Cloud AI providers require an active connection.
- **Check your account or API key**: Open **Settings -> AI Assistant** to verify that you are signed in to Brinsharp Pro or that your chosen provider key (OpenAI, Claude, OpenRouter, or Groq) is entered correctly.
- **Using local Ollama models**: Make sure Ollama is running on your computer and the selected model has finished downloading.

---

## 3. Voice Dictation or Live Voice Issues

- **Microphone permission**: Confirm that Brinsharp has microphone access in your system privacy settings.
- **Offline Hex dictation**: Open **Settings -> Voice** to verify that the local Hex voice engine is installed and ready.
- **Switching between Spotlight and Chat Live Voice**: Only one live voice session can run at a time; close one before starting the other.

---

## 4. Telegram Bot Not Responding

- **Keep Brinsharp open**: The Telegram Bot runs while Brinsharp Desktop is open and your computer is awake.
- **Check your Allowed User IDs**: Open **Settings -> Bot** and make sure your numeric Telegram User ID (from `/id`) is listed.
- **Test the connection**: Click **Test Connection** in **Settings -> Bot** to verify your bot token is active.

---

## 5. PDF Search or Citations Missing

- **Wait for indexing to finish**: When you open a new PDF, look at the status badge in the bottom-right corner of the PDF tab. Once it shows the page count instead of `Indexing...`, full search and `@` AI citations are ready.
- **Scanned image-only PDFs**: PDFs without embedded text layers cannot be searched by text until OCR is applied.

---

## 6. Export Looks Different Than Expected

- **Use Live Preview**: Check the export preview before saving to confirm theme colors, page breaks, and table widths.
- **Switch themes if needed**: PDF exports follow your active Brinsharp theme. If you want a bright white printable page, switch to **Minimal Light** or **Nordic Mist** before exporting.
