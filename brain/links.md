# Smart Links, Hover Previews, Grids & Cinema Player

Brinsharp turns external URLs (websites, YouTube videos, Pinterest pins, X/Twitter posts, Reddit threads, TikToks, Spotify tracks, GitHub repos, and more) into fast interactive previews right inside your notes.

---

## 1. Named Links (`[Google](url)`) in Paragraphs & Tables

When you write a named Markdown link like `[Google](https://www.google.com)` or `[Twitter](https://x.com/...)` inside a paragraph, on its own line, or inside a table cell, it stays as clean clickable text (**Google** / **Twitter**) rather than turning into a large card:

```markdown
Check out [Google](https://www.google.com) or this thread on [Twitter](https://x.com/BenjaminDEKR/status/2124981146136072686).
```

- **Smart Hover Card**: Hovering over a named link (including bold `**[Google](url)**`) opens a compact preview card inside the editor bounds so it never bleeds over sidebars. It flips above or below the text automatically and stays open when you move your pointer onto the card to **Copy**, **Open**, **Peek**, or **Play**.
- **Links Inside Tables**: Table cells keep named links clean without unfolding raw `[label](url)` text. Use `Ctrl + Click` (`Cmd + Click` on macOS) to open a link in your browser (or YouTube modal). Clicking the Link icon in the table toolbar opens a compact two-button menu (`Add` / `Remove` and close) without colliding with the hover preview or editor selection toolbar.
- **Click Behavior**:
  - Clicking a **YouTube** link opens the borderless 16:9 Cinema Modal (unless disabled in Settings).
  - Clicking any other link opens it in your default browser.

---

## 2. Standalone Bare URLs (Smart Link Strips)

Place a bare URL or autolink on its own line:

```markdown
https://www.pinterest.com/pin/123456789/
<https://github.com/tauri-apps/tauri>
```

- Renders as a full-width **Smart Link Strip** with platform accent, favicon/badge, title, source/author, hover actions (**Peek**, **Copy**, **Open**, **Edit Source**), and a right-aligned thumbnail.
- **Preview Lock & Direct Selection**: Clicking on or near a strip will not accidentally flip it back to raw source. Dragging across one or more strips selects the underlying Markdown cleanly for Copy, Cut, or Delete without opening the URL. Click **Edit Source** to edit the raw URL; moving the cursor away or pressing `Esc` returns it to preview.
- **Visual Media Peek**: Clicking the thumbnail (or the **Peek** button) on a Pinterest pin, social post, or article with a preview image opens a borderless high-resolution image lightbox (`Esc` or click outside to close).

---

## 3. Side-by-Side Link Grids (1 to 3 Columns)

To display 1, 2, or 3 link cards side-by-side (useful for moodboards, YouTube playlists, research dashboards, or bookmark shelves), use a `links` fenced block with an optional column count (`1`, `2`, or `3`):

````markdown
```links 3
https://www.youtube.com/watch?v=dQw4w9WgXcQ
[Twitter](https://x.com/BenjaminDEKR/status/2124981146136072686)
https://www.pinterest.com/pin/123456789/
```
````

- ` ```links ` without a number automatically picks `1` to `3` columns based on the number of links inside, using the same flat card layout as standalone URLs.
- Accepted fence headers: ` ```link 2 `, ` ```links 2 `, ` ``` links 3 `, ` ```link-grid 2 `, and ` ```links-grid 3 `.
- Values above `3` clamp to `3` columns, and `0` clamps to `1`.
- Click the hover **Edit** icon on the top-right of the grid to enter Source mode; click **Preview** or press `Esc` when done.
- **Global Grid Mode**: You can also set **Settings -> Look & Feel -> Link & YouTube Cards -> Grid Columns** to `2` or `3` to automatically group consecutive standalone link lines into side-by-side cards.

---

## 4. Borderless 16:9 YouTube Cinema Player

Any valid YouTube URL works (`youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/embed/`, `/live/`), including timestamps (`?t=90`, `?t=1m30s`, `?start=45`):

- Opens in a borderless 16:9 modal using privacy-enhanced `youtube-nocookie.com`.
- Hover the top-right corner for **Open on YouTube** and **Close** buttons.
- Press `Esc` or click outside to close; audio stops immediately.

---

## 5. Supported Social & Media Platforms

Brinsharp fetches metadata natively in Rust (avoiding browser CORS limits) using official oEmbed endpoints and OpenGraph preview headers:

| Platform | Metadata & Preview |
| :--- | :--- |
| **YouTube** | Video title, channel author, HQ thumbnail, borderless 16:9 cinema modal |
| **Pinterest** (`pinterest.*`, `pin.it`) | Pin title, author, high-res pin thumbnail, Visual Media Peek |
| **X / Twitter** (`x.com`, `twitter.com`) | Post author, title/excerpt, oEmbed & preview card |
| **Instagram / Threads** | Title, description, preview image & Visual Media Peek |
| **Reddit** | Post title, subreddit/author, preview card |
| **TikTok / Vimeo / Spotify** | Title, creator, thumbnail via oEmbed |
| **Any Website** | `og:title`, `og:description`, `og:image`, `og:site_name`, favicon |

---

## 6. Customization (`Settings -> Look & Feel -> Link & YouTube Cards`)

Every display option updates live:

- **Rich Link Preview Cards**: Master toggle on/off.
- **Link Style**: `Smart Strip (Default)`, `Compact Card`, or `Minimal Bar`.
- **Grid Columns**: `1` (Full-Width Strips), `2`, `3`, or `4`.
- **Card Width**: `Full Width (100%)`, `Medium (680px)`, or `Compact (520px)`.
- **Card Size**: `Compact`, `Default`, or `Large`.
- **Thumbnail Position**: `Right (Default)`, `Left`, or `Hidden`.
- **Show Description**: Show or hide the secondary description/path line.
- **YouTube Borderless Player**: Switch between the in-app cinema modal and opening in your default browser.

---

## 7. URL Validation & Safety

- Only well-formed `http://` and `https://` URLs with valid domains are rendered or fetched.
- Malformed or shorthand hosts (`https://00`, `https://0.0.0.0`, `https://123456`), embedded credentials (`user@host`), control characters/`%00`, URLs over **2048 characters**, and URLs with more than **64 path segments** are ignored and remain plain text.
