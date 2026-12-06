# Prompt Engineering

Clear prompts save back-and-forth. Whether you are summarizing a PDF, comparing notes, or generating a `.canvas` diagram, giving Lumina specific sources and a concrete output format produces much better results on the first try.

## A Simple Structure That Works

```text
[Source / Context] + [Task] + [Output Format] + [Limits]
```

- **Source**: Point directly to `@note`, `@folder`, or `@document.pdf`.
- **Task**: Say what you actually want—summarize, compare, extract, draft, critique, or diagram.
- **Output Format**: Specify a bullet list, Markdown table, new note, or `.canvas` diagram.
- **Limits**: Add length limits, page citations, or folder rules when they matter.

## Examples: Vague vs. Specific

| Instead of | Try |
| :--- | :--- |
| "Summarize my PDF" | "Summarize `@attention.pdf` in 5 bullet points with `[p. X]` citations, focusing on Table 3." |
| "Make an auth diagram" | "Create an `architecture` canvas diagram named **Auth Flow** (`LR`) with Browser, API Gateway, OAuth Service, and Token DB grouped into Client and Backend." |
| "Help with my notes" | "Compare `@Lecture 3` and `@Lecture 4`, list any contradictions or missing steps, and save the result in `Study/`." |
| "Organize my files" | "List all notes tagged `#draft` that have no backlinks in a Markdown table." |
| "Email Sarah" | "Draft an email to Sarah (`sarah@company.com`) summarizing `@Launch Plan` in 4 bullet points with next steps." |

## Grounding Answers with `@mentions`

- **`@Note`**: Attaches the full note to your prompt.
- **`@Folder`**: Includes the notes inside that folder and its subfolders.
- **`@Document.pdf`**: Searches the PDF's local index and pulls the most relevant pages with page numbers.
- **Drag and Drop**: Drag any note, folder, or PDF from the Explorer straight into the composer.
- **Active Tab**: If a note or PDF is already open, you can refer to it directly ("explain section 2 of this file").

## Working with PDFs

- **Specific lookups**: *"What does `@thesis.pdf` report in Table 2 and Equation 4? Include page numbers."*
- **Plain-language explanations**: *"Explain how `@paper.pdf` avoids overfitting and cite `[p. X]` for each point."*
- **Comparing with your notes**: *"Compare `@paper.pdf` against `@Research Notes`. Which points are supported and what is missing?"*

## Generating `.canvas` Diagrams

When you want an editable `.canvas` file instead of a text diagram, mention **canvas**, the layout (`flowchart`, `architecture`, `mindmap`, `concept-map`, or `timeline`), and the direction (`LR` or `TB`):

- *"Create an architecture canvas diagram titled **Sync Engine** (`LR`) grouped into Local Storage, Sync Queue, and Cloud Backup."*
- *"Turn `@Neuroscience` into a mindmap canvas diagram with 6 main branches."*
- *"Read `@paper.pdf` and create a concept-map canvas showing its main modules and data flow."*

You do not need to give coordinates—Lumina calculates spacing, frames, and arrow routing automatically.

## Drafting & Sending Emails

Lumina can draft and send emails directly from chat using your connected Google account—works in **all modes** (Chat, Plan, Research, Creative, Deep, and Code):

- *"Draft an email to `alex@example.com` summarizing `@Meeting Notes` and asking for feedback by Friday."*
- *"Write a follow-up email to Sarah about the launch timeline."* (If Sarah's email is saved in Lumina Memory, Lumina fills it in automatically; otherwise provide it once and Lumina remembers it for next time.)
- Lumina **never** sends an email automatically. It renders a clean inline email card with a **Send** button—click the card to open the borderless compose modal, review or edit **From**, **To**, **Subject**, and body, and click **Send** when ready. Markdown formatting is automatically converted to clean HTML for the recipient.

## Modes & Voice Prompts

- **Chat Mode**: Use for Q&A, brainstorming, reviewing notes, drafting emails, and web research without changing files.
- **Agent Mode**: Use when you want Lumina to create or edit notes, build `.canvas` files, draft emails, or organize folders.
- **Voice Dictation (`Shift + Alt + V`)**: Dictate a prompt and press `Enter`. Toggle **Review Voice in Composer** in **Settings → AI Assistant** if you want to edit the transcript before sending; turn it off to send right away.
- **Real-Time Live Voice (`Shift + Alt + L`)**: Launch hands-free two-way voice chat inline inside Lumina Chat across all supported AI models (or via the Spotlight floating window). Say *"keep quiet"* or *"just listen"* for Quiet-Listen mode, *"open a note and write whatever we say"* for silent note-capture, and press `Space` anytime to interrupt.

## Starter Templates

### Paper Breakdown
```text
Read @paper.pdf and give me:
1. Main claim in 2 sentences
2. Method steps with [p. X] citations
3. Key numbers in a Markdown table
4. 3 open limitations or questions
```

### Notes to Canvas
```text
Using @FolderOrNote, create a native canvas diagram titled "[Topic] Overview":
- Layout: architecture (LR)
- Group related items into frames
- Keep node labels short (2–5 words) and label the arrows
```

### Workspace Link Audit
```text
Find broken wikilinks and orphan notes in my workspace, then suggest 5 useful links between existing notes.
```
