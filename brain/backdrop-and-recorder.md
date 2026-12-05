# App Backdrop Frame & Lumina Studio Recorder

Lumina v3.2.3 introduces a studio-grade **App Backdrop Frame** and a built-in **Lumina Studio Screen Recorder** so you can customize your workspace aesthetic and record clean walkthroughs without leaving Lumina.

## Studio App Backdrop Frame
- **Open from ActivityBar**: Click the **App Backdrop** frame icon on the left ActivityBar to open the floating dropdown parallel to the rail (or toggle with `Ctrl + Alt + B` / `⌘⌥B` on macOS, or configure in **Settings → Look & Feel**).
- **Presets & Custom Wallpapers**: Choose from 11 built-in studio-grade `1280×720` offline wallpapers (shared with Note Covers), upload any custom image, or click the **None** icon to return to a solid edge-to-edge frame.
- **Lightweight 60fps Controls**: Adjust **Padding**, **Corner Radius**, **Blur**, and **Dim** smoothly with single-RAF CSS variable updates and commit-on-release persistence. When enabled, the outer wallpaper border also acts as a window drag region.

## Lumina Studio Screen Recorder
- **Open from ActivityBar**: Click the **Screen Recorder** video icon on the left ActivityBar (or press `Ctrl + Shift + R` / `⌘⇧R` on macOS).
- **Capture Options**: Toggle **Voice Mic** narration, **App Audio**, **Backdrop Frame** (reuses your active App Backdrop without duplicating it), live **Keystrokes** overlay, and **Video Quality** (`1080p`, `1440p`, or `Native`).
- **Recording & Saving**: Confirm in the native Lumina dialog, record with the compact floating bar (live timer, mic meter, mute, pause/resume, stop), monitor post-stop **Processing Recording** progress, and choose any destination via the native OS **Save File Picker** with chunked disk writing for long recordings.
- **Escape & Zen Mode**: Pressing `Escape` closes the topmost recorder or backdrop overlay without exiting Zen Mode.
