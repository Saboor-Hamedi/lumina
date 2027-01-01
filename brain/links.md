# Smart Links, Hover Previews, Grids & Cinema Player

Brinsharp turns external URLs (websites, YouTube videos, Pinterest pins, X/Twitter posts, Reddit threads, TikToks, Spotify tracks, GitHub repos, and more) into fast interactive previews right inside your notes.

---

## 1. Named Links (`[Google](url)`) in Paragraphs & Tables

When you write a named Markdown link like `[Google](https://www.google.com)` or `[Twitter](https://x.com/...)` inside a paragraph, on its own line, or inside a table cell, it stays as clean clickable text (**Google** / **Twitter**) rather than turning into a large card:

```markdown
Check out [Google](https://www.google.com) or this thread on [Twitter](https://x.com/BenjaminDEKR/status/2124981146136072686).
```

- **Smart Hover Card**: Hovering over a named link (including bold `**[Google](url)**`) opens a compact preview card inside the editor so it never overlaps sidebars. It flips above or below the text automatically and stays open when you move your pointer onto it to **Copy**, **Open**, **Peek**, or **Play**.
- **Links Inside Tables**: Table cells keep named links clean without unfolding raw `[label](url)` syntax. Use `Ctrl + Click` (`Cmd + Click` on macOS) to open a link in your browser (or YouTube modal). Clicking the Link icon in the table toolbar opens a compact menu to **Add** or **Remove** the link without colliding with other panels.
- **Click Behavior**:
  - Clicking a **YouTube** link opens the borderless 16:9 Cinema Player (unless disabled in Settings).
  - Clicking any other link opens it in your default browser.

---

## 2. Standalone Bare URLs (Smart Link Strips)

Place a bare URL on its own line:

```markdown
https://www.pinterest.com/pin/123456789/
<https://github.com/Saboor-Hamedi/brinsharp>
```

- Renders as a full-width **Smart Link Strip** with site badge, title, source/author, hover actions (**Peek**, **Copy**, **Open**, **Edit Source**), and a thumbnail.
- **Preview Lock & Easy Selection**: Clicking near a strip will not accidentally flip it back to raw text. Dragging across strips selects the underlying Markdown cleanly for Copy, Cut, or Delete without opening the link. Click **Edit Source** to edit the URL; moving away or pressing `Esc` returns it to preview.
- **Visual Media Peek**: Clicking the thumbnail (or **Peek**) on a Pinterest pin, social post, or article with a preview image opens a borderless high-resolution lightbox (`Esc` or click outside to close).

---

## 3. Side-by-Side Link Grids (1 to 3 Columns)

To display 1, 2, or 3 link cards side-by-side (great for moodboards, YouTube playlists, research dashboards, or bookmark shelves), use a `links` block with an optional column count (`1`, `2`, or `3`):

````markdown
```links 3
https://www.youtube.com/watch?v=dQw4w9WgXcQ
[Twitter](https://x.com/BenjaminDEKR/status/2124981146136072686)
https://www.pinterest.com/pin/123456789/
```
````

- Using ` ```links ` without a number automatically picks `1` to `3` columns based on how many links are inside.
- You can also write ` ```link 2 `, ` ```links 2 `, ` ```link-grid 2 `, or ` ```links-grid 3 `.
- Click the hover **Edit** icon on the top-right of the grid to edit the links; click **Preview** or press `Esc` when done.
- **Global Grid Mode**: You can also set **Settings -> Look & Feel -> Link & YouTube Cards -> Grid Columns** to `2` or `3` to automatically group consecutive standalone links into side-by-side cards.

---

## 4. Borderless 16:9 YouTube Cinema Player

Any standard YouTube link works (regular videos, short links, Shorts, embeds, live streams, and timestamps like `?t=90` or `?t=1m30s`):

- Opens in a borderless 16:9 privacy-enhanced player right inside Brinsharp.
- Hover the top-right corner for **Open on YouTube** and **Close** buttons.
- Press `Esc` or click outside to close; playback stops immediately.

---

## 5. Supported Platforms

Brinsharp fetches link titles, authors, and preview thumbnails automatically for popular sites and general webpages:

| Platform | Preview Details |
| :--- | :--- |
| **YouTube** | Video title, channel name, thumbnail, borderless 16:9 cinema player |
| **Pinterest** | Pin title, creator, high-res pin thumbnail, Visual Media Peek |
| **X / Twitter** | Post author, excerpt, preview card |
| **Instagram / Threads** | Title, description, preview image & Visual Media Peek |
| **Reddit** | Post title, community/author, preview card |
| **TikTok / Vimeo / Spotify** | Title, creator, thumbnail |
| **Any Website** | Page title, description, preview image, site name, icon |

---

## 6. Customization (`Settings -> Look & Feel -> Link & YouTube Cards`)

Every display option updates live:

- **Rich Link Preview Cards**: Master toggle on/off.
- **Link Style**: `Smart Strip (Default)`, `Compact Card`, or `Minimal Bar`.
- **Grid Columns**: `1` (Full-Width Strips), `2`, `3`, or `4`.
- **Card Width**: `Full Width (100%)`, `Medium (680px)`, or `Compact (520px)`.
- **Card Size**: `Compact`, `Default`, or `Large`.
- **Thumbnail Position**: `Right (Default)`, `Left`, or `Hidden`.
- **Show Description**: Show or hide the secondary description line.
- **YouTube Borderless Player**: Choose between the in-app cinema player or opening in your default browser.

---

## 7. Link Safety

Only valid `http://` and `https://` web links are turned into previews. Incomplete, malformed, or unusually long links stay safely as plain text.
