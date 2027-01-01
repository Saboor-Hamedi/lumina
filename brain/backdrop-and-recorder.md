# App Backdrop Frame & Screen Recorder

Brinsharp includes an **App Backdrop Frame** for framing your workspace with a wallpaper and a built-in **Screen Recorder** for capturing walkthroughs without third-party tools.

## App Backdrop Frame

- **Open from the ActivityBar**: Click the **App Backdrop** icon on the left ActivityBar to open the dropdown next to the rail, press `Ctrl + Alt + B` (`Cmd + Option + B` on macOS), or configure it in **Settings -> Look & Feel**.
- **Presets & Custom Images**: Pick from 11 built-in `1280x720` offline wallpapers (shared with Note Covers), upload your own image, or click **None** to return to an edge-to-edge window.
- **Live Controls**: Adjust **Padding**, **Corner Radius**, **Blur**, and **Dim** in real time. Changes update CSS variables on animation frames and save when you release the slider. When a backdrop is active, the outer border also works as a window drag region.

## Screen Recorder

- **Open from the ActivityBar**: Click the **Screen Recorder** icon on the left ActivityBar or press `Ctrl + Shift + R` (`Cmd + Shift + R` on macOS).
- **Capture Options**: Toggle **Voice Mic** narration, **App Audio**, **Backdrop Frame** (reuses your active App Backdrop), live **Keystrokes** overlay, and **Video Quality** (`1080p`, `1440p`, or `Native`).
- **Recording & Saving**: Confirm in the capture dialog, control the session from the floating bar (timer, mic meter, mute, pause/resume, stop), wait for the brief processing bar, and pick a save location in your OS file dialog. Brinsharp saves **MP4** when supported by your system (with automatic **WebM** fallback), uses a pinned Web Audio graph so audio stays intact on long recordings, and writes chunks to disk to keep memory usage steady.
- **Escape & Zen Mode**: Pressing `Escape` closes the topmost recorder or backdrop popover without leaving Zen Mode.
