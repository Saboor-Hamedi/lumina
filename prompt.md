You already have a strong foundation (local-first Markdown, `.canvas`, PDFs, Knowledge Graph, detached AI dock, Live Voice + Quiet-Listen, Google OAuth/Drive/Gmail, and Studio Recorder). The highest-leverage next additions are ones that **compound what you already built**:

### 1. Close the Loop on Gmail & Google Workspace
- **Email Attachments from Notes**: Attach any `@Note` (auto-exported as a themed PDF) or local file right inside the borderless `draftEmail` modal.
- **Inbox Triage & Smart Replies**: Ask Lumina *"summarize my unread emails"* or *"draft a reply to Alex"* — it reads the thread and opens the same inline editable email card pre-wired as a proper reply.
- **Calendar Event Card (`draftEvent`)**: Same human-in-the-loop card pattern as `draftEmail` — *"schedule a 30-min sync with Sarah tomorrow at 2pm"* → preview/edit → click **Create Event**, or pull today's schedule into your Daily Note.

### 2. One-Click Meeting Mode *(Combines Quiet-Listen + Notes + Email)*
- Turn your new Quiet-Listen & silent note-capture into a dedicated **Meeting Mode**: Lumina listens quietly in the background, organizes the conversation into **Summary**, **Decisions**, and **Action Items** (`- [ ]`), and at the end offers a one-click **Draft Follow-Up Email** to participants.

### 3. Inline Diff Review for AI Note Edits
- When Lumina updates a note via `updateFile`, render subtle green/red inline hunks inside CodeMirror with **Accept / Reject** per section (and **Accept All / Undo**). Builds huge trust for heavy editing workflows without leaving the note.

### 4. Native Web Clipper & Rich Link Cards *(Using Rust Backend)*
- Because you have Tauri/Rust, you can fetch any URL with zero CORS issues: turn pasted URLs into clean **bookmark cards** or clip full articles into local Markdown notes with frontmatter (`source`, `clippedAt`, `tags`).

### 5. Live Vault Queries (` ```query ` Dashboards)
- Let users drop a small query block into a note (e.g., *all unchecked tasks in `/Projects`* or *notes tagged `#research`*) that renders as a live, interactive table pulled from frontmatter and tasks.

### 6. Proactive "Related Notes" in the Right Inspector
- Reuse your local search/embedding index to quietly surface **related notes** and **unlinked mentions** for whatever paragraph you're currently writing—no prompt required.

---

Which of these feels closest to how you want Lumina to feel next — **productivity/communication** (Email + Calendar + Meeting Mode), **AI editing power** (Inline Diffs + Live Queries), or **research/capture** (Web Clipper + Related Notes)?
