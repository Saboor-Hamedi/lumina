# Basic Markdown Syntax

These are the core Markdown elements you will use every day to structure notes, format text, build lists, and add links or images.

---

## Headings

Use `#` characters to create headings from H1 to H6:

```markdown
# Heading Level 1
## Heading Level 2
### Heading Level 3
#### Heading Level 4
##### Heading Level 5
###### Heading Level 6
```

### Alternative Style (Setext)

For Heading 1 and Heading 2, underline syntax also works:

```markdown
Heading Level 1
===============

Heading Level 2
---------------
```

> [!TIP]
> Keep Heading 1 (`#`) for the document title. Most tools treat the first H1 as the page title automatically.

---

## Paragraphs & Line Breaks

Separate paragraphs with a blank line:

```markdown
This is a paragraph. It contains some text.
This is still the same paragraph because there is no blank line.

This is a new paragraph because there is a blank line between them.
```

For a soft line break inside the same paragraph, end the line with **two spaces** or use `<br>`:

```markdown
This line ends with two spaces.  
This is the next line in the same paragraph.
```

---

## Text Emphasis

Use asterisks (`*`) or underscores (`_`) for italic, bold, strikethrough, and highlights:

```markdown
*This is italic* or _This is italic_
**This is bold** or __This is bold__
***This is bold and italic*** or ___This is bold and italic___
~~This is strikethrough~~
==This is highlighted==
```

> [!TIP]
> **Selection Wrapping:** Select any text and press `*`, `_`, `` ` ``, `~`, `(`, `[`, `{`, `"`, or `'` to wrap it without replacing your selection. The inner text stays selected, so pressing `*` twice turns `word` into `**word**`.

---

## Lists

### Unordered Lists

Use `-`, `*`, or `+`:

```markdown
- Item 1
- Item 2
  - Nested subitem A
  - Nested subitem B
- Item 3
```

### Ordered Lists

Use numbers followed by a period:

```markdown
1. First step
2. Second step
   1. Sub-step A
   2. Sub-step B
3. Third step
```

> [!NOTE]
> Markdown renders ordered lists sequentially even if the raw numbers in the source are out of order.

### Smart List Editing in Brinsharp

Brinsharp handles common list-editing mechanics automatically:

- **Auto-renumbering ordered lists:** Inserting an item in the middle (`Enter`), indenting/outdenting (`Tab` / `Shift + Tab`), moving lines (`Alt + Up / Down`), or duplicating lines (`Shift + Alt + Up / Down`) renumbers sibling items at that level in a single undoable step.
- **Smart nested exit:** Pressing `Enter` on an indented empty item (`    - `) outdents it one level (`  - `) instead of erasing the whole line. Pressing `Enter` on an empty root item (`- `) exits the list.
- **Quoted lists:** Lists inside blockquotes (`> - item`, `> 1. item`) keep the quote prefix; pressing `Enter` on an empty quoted bullet drops the bullet while keeping `> `.
- **Soft continuation (`Shift + Enter`):** Inserts an aligned continuation line inside a list item without creating a new marker.
- **Smart Backspace:** Pressing `Backspace` at the end of an empty list, task, or quote marker (`- `, `1. `, `- [ ] `, `> `) outdents if nested or removes the marker in one press.
- **Code-fence safe:** List, task, and blockquote continuation stay off inside fenced code blocks (```` ``` ````).

---

## Links

### Inline Links
```markdown
[Brinsharp Documentation](https://github.com/Saboor-Hamedi/brinsharp)
```

### Links with Tooltips
```markdown
[Visit Website](https://example.com "Hover preview title")
```

### Reference-Style Links
```markdown
[Click here for reference][ref-link]

[ref-link]: https://example.com "Optional Title"
```

### Internal / Relative Links
```markdown
[Architecture Guide](../purpose.md)
[Code Reference](../references/02-code-and-syntax.md)
```

---

## Images

Images use the same syntax as links, prefixed with `!`:

```markdown
![Brinsharp Logo](./assets/logo.png)
![Screenshot](https://example.com/screenshot.png "Dashboard Overview")
```

### Resized Images
In Brinsharp you can resize images directly in Markdown (`![Brinsharp Logo|400px|center](./assets/logo.png)`), or use standard HTML:

```html
<img src="./assets/logo.png" width="400" alt="Brinsharp Logo" />
```

---

## Blockquotes

Start lines with `>` to create a blockquote:

```markdown
> "Simplicity is prerequisite for reliability."
> - Edsger W. Dijkstra

> Nested blockquote level 1
>> Nested blockquote level 2
>>> Nested blockquote level 3
```

> [!TIP]
> Pressing `Enter` on an empty nested blockquote (`>> `) steps down one level (`> `) before exiting the quote. Blockquotes containing lists (`> - item`, `> 1. item`, `> - [ ] task`) continue as quoted lists automatically.

---

## Horizontal Rules

Three or more dashes (`---`), asterisks (`***`), or underscores (`___`) on their own line draw a divider:

```markdown
---
```
