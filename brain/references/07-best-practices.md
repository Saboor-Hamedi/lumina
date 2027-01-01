# Best Practices & Markdown Cheat Sheet

Clean, consistent Markdown keeps your notes readable in both Brinsharp and any plain-text editor.

---

## Best Practices

### 1. Keep a Clear Heading Hierarchy
- Use one **Heading 1** (`#`) for the document title.
- Group main sections under **Heading 2** (`##`) and subsections under **Heading 3** (`###`).
- Avoid jumping levels (such as going straight from H1 to H4).

### 2. Leave Blank Lines Around Blocks
Put an empty line before and after headings, code blocks, tables, and lists:

```markdown
<!-- Good -->
## Section Title

Here is the paragraph.

- List item 1
- List item 2

<!-- Bad -->
## Section Title
Here is the paragraph.
- List item 1
- List item 2
```

### 3. Write Descriptive Link Text
Describe where a link goes instead of using generic labels:
- **Good**: [Read the Brinsharp Architecture Guide](../purpose.md)
- **Bad**: [Click here](../purpose.md)

---

## Quick Reference Cheat Sheet

| Syntax | Description | Example |
| :--- | :--- | :--- |
| `# Heading` | Heading Level 1 | `# Title` |
| `**text**` | Bold text | `**bold**` |
| `*text*` | Italic text | `*italic*` |
| `~~text~~` | Strikethrough | `~~removed~~` |
| `==text==` | Highlight | `==important==` |
| `[text](url)` | Hyperlink | `[Google](https://google.com)` |
| `![alt](url)` | Image | `![logo](logo.png)` |
| `` `code` `` | Inline code | `` `const x = 1;` `` |
| `> text` | Blockquote | `> Quotation` |
| `- [ ] task` | Unchecked task | `- [ ] Todo item` |
| `- [x] task` | Completed task | `- [x] Finished` |
| `\| a \| b \|` | Table | `\| Header \| Value \|` |
| `---` | Horizontal Rule | `---` |
