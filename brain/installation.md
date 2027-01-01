# Installation

Brinsharp runs natively on **macOS**, **Windows**, and **Linux**. Your notes stay in a normal folder on your computer, so installing or updating the app never locks in or touches your data.

Download the latest release from the [Brinsharp Releases page](https://github.com/Saboor-Hamedi/brinsharp/releases).

---

## macOS

### 1. Choose the Right Download
- **Apple Silicon (M1, M2, M3, M4)**: Download the `aarch64` `.dmg` file.
- **Intel Mac**: Download the `x64` `.dmg` file.

### 2. Install the App
1. Double-click the downloaded `.dmg` file to open it.
2. Drag **Brinsharp** into your **Applications** folder.
3. Eject the installer volume from Finder.

### 3. Allow First Launch (macOS Gatekeeper)
Because Brinsharp is an independent open-source app, macOS may show a security notice on the very first launch (such as *"Apple could not verify Brinsharp"* or *"Brinsharp is damaged and can't be opened"*). This is normal for unnotarized macOS apps.

**Fastest way (Terminal — works on all macOS versions, including Sonoma & Sequoia):**

1. Open the **Terminal** app on your Mac.
2. Run this command to clear the download quarantine flag:

```bash
xattr -cr /Applications/Brinsharp.app
```

3. Open **Brinsharp** normally from **Applications** or Spotlight.

**Alternative way (System Settings):**

1. Try opening **Brinsharp** once from **Applications**, then click **Done** or **Cancel** on the macOS notice.
2. Open **System Settings -> Privacy & Security**.
3. Scroll to the **Security** section and click **Open Anyway** next to Brinsharp.
4. Confirm with your Mac password or Touch ID.

You only need to do this once after installing or updating.

---

## Windows

1. Download the Windows installer (`.exe` or `.msi`) from the Releases page.
2. Double-click the installer to begin.
3. If **Windows SmartScreen** shows *"Windows protected your PC"*, click **More info**, then click **Run anyway**.
4. Follow the installer prompts and launch **Brinsharp**.

On first launch, Brinsharp automatically creates a default `brinsharp` folder inside your **Documents** folder (including OneDrive-synced Documents folders). You can switch to any existing folder at any time from the Workspace Switcher in the Title Bar.

---

## Linux

### AppImage (Works on Most Distros)
1. Download the `.AppImage` file from the Releases page.
2. Make it executable and launch it:

```bash
chmod +x Brinsharp*.AppImage
./Brinsharp*.AppImage
```

### Debian / Ubuntu (`.deb`)
1. Download the `.deb` package from the Releases page.
2. Install it from your Software Center or via Terminal:

```bash
sudo dpkg -i Brinsharp*.deb
```

---

## Updating Brinsharp

- Open **Settings -> Updates** inside Brinsharp to check for new releases.
- You can also install a newer release right over your existing installation. Your notes, folders, Canvas boards, and settings remain untouched.

---

## Next

- [Keyboard Shortcuts](shortcuts.md)
- [Prompt Engineering](how-to-ask-lumina.md)
- [Smart PDFs & Canvas](pdf-and-ai-canvas.md)
- [Markdown Syntax Reference](references/01-basic-syntax.md)
