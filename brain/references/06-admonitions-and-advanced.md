# Callouts & Advanced Markdown

Brinsharp supports callout boxes, YAML front matter, footnotes, emoji shortcodes, and character escaping.

---

## Callouts & Admonitions

Use blockquote syntax with a `[!TYPE]` header to create styled callout boxes:

### Note
```markdown
> [!NOTE]
> Notes highlight extra context and background details.
```

### Tip
```markdown
> [!TIP]
> Use keyboard shortcuts to move through notes without touching the mouse.
```

### Warning
```markdown
> [!WARNING]
> Deleting a note removes the file from disk unless you have a backup.
```

### Important
```markdown
> [!IMPORTANT]
> Configure your API key in Settings before using cloud AI models.
```

### Caution
```markdown
> [!CAUTION]
> Permanent deletion removes a note from your computer and cannot be undone unless you have a backup.
```

---

## Front Matter (YAML Metadata)

Place structured YAML metadata at the very top of a note:

```yaml
---
title: Advanced Markdown Guide
author: Brinsharp Core Team
date: 2026-09-01
tags:
  - documentation
  - reference
  - guide
status: published
---
```

---

## Footnotes

Attach footnotes with numeric or named anchors:

```markdown
Brinsharp stores documents locally on your computer.[^local-first]

[^local-first]: Local-first storage avoids cloud lock-in and keeps your notes private.
```

---

## Shortcodes

Brinsharp supports GitHub-style shortcodes inside notes:

```markdown
:rocket:
:star:
:bulb:
:fire:
:tada:
:white_check_mark:
```

---

## Escaping Characters

To display characters that Markdown normally parses as formatting, put a backslash (`\`) in front of them:

```markdown
\*This is literal asterisk text, not italic\*
\# This is not a heading
\[This is not a link\]
```
