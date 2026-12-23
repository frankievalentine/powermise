---
title: Getting started
description: Install powermise, let it set up mise, and take a first look around.
---

powermise is an unofficial companion to [mise](https://mise.jdx.dev) — it
isn't made by the mise team. It runs on macOS, Windows, and Linux.

## 1. Install powermise

The quickest way is the install script, which downloads the latest release,
checks it against the release's checksums, and installs it:

```sh
# macOS and Linux
curl -fsSL https://powermise.pages.dev/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://powermise.pages.dev/install.ps1 | iex
```

On macOS it puts **powermise.app** in Applications (your own `~/Applications` if
you can't write to the shared one). powermise needs macOS 12 or newer. On Linux it installs the
`.deb` or `.rpm` through your package manager (which asks for your password),
or the AppImage in `~/.local/bin` where neither fits. On Windows it installs
for your account only, with no administrator prompt. It can also install
[a certain version or kind of package](/update-or-remove/#install-script-options).

Or download an installer from the [latest release](https://github.com/frankievalentine/powermise/releases/latest):

| System | File |
| --- | --- |
| macOS (Apple Silicon and Intel) | `powermise-macos-universal.dmg` |
| Windows | `powermise-windows-x64-setup.exe` (or the `.msi`) |
| Linux x64 | `powermise-linux-x86_64.AppImage`, `-amd64.deb`, or `-x86_64.rpm` |
| Linux ARM | `powermise-linux-aarch64.AppImage`, `-arm64.deb`, or `-aarch64.rpm` |

### Opening it the first time

powermise isn't code-signed yet: Apple and Microsoft can't vouch for who made it,
so your system asks before opening it the first time. That's one extra step, once.
The install script skips it on macOS, and on Linux there's nothing to approve.

**macOS.** Opening a downloaded copy shows *“powermise” Not Opened* (or *Apple
could not verify…*). Click **Done**, then either:

- open **System Settings › Privacy & Security**, scroll to **Security**, click
  **Open Anyway** next to *“powermise” was blocked*, and confirm with your
  password; or
- run this in Terminal, then open powermise as usual:

  ```sh
  xattr -dr com.apple.quarantine /Applications/powermise.app
  ```

**Windows.** If **Windows protected your PC** appears, click **More info**, then
**Run anyway**. The install script doesn't trigger this.

Some Windows 11 PCs also have **Smart App Control**, which can block apps that
aren't signed, powermise included, even when the install script installs them. It
has no **Run anyway** and no way to allow one app. To check, open **Windows
Security › App & browser control › Smart App Control settings**. If it's on, wait
for a signed release rather than turning it off: it protects the whole PC.

**Linux.** The `.deb` and `.rpm` install like any local package — nothing to
approve (the install script uses them). An AppImage needs two things first:

- make it executable — `chmod +x powermise-linux-*.AppImage`, or tick **Allow
  executing file as program** in its Properties;
- FUSE 2 — `sudo apt install libfuse2` (`libfuse2t64` on Ubuntu 24.04 and
  later), `sudo dnf install fuse-libs`, or `sudo pacman -S fuse2`.

## 2. mise

powermise runs [mise](https://mise.jdx.dev) for everything it does. If you
don't have it, the Welcome screen installs it for you — mise's own installer on
macOS and Linux, winget or Scoop on Windows — then adds the one line that turns
it on in your terminal, after showing it to you. powermise works with mise **2026.7.18 or newer**, and is
designed around **2026.10 or newer**, the version a fresh install gets.

### What your system may ask

powermise runs as you, never as an administrator. It doesn't need Full Disk
Access, Accessibility, or notifications. Your system may still ask about a few
things, only when you use them:

- **macOS** asks before powermise reads a project in Documents, Desktop,
  Downloads, or on an external or network drive. If you say no, change it later
  in **System Settings › Privacy & Security › Files and Folders**
  ([more](/projects/#when-macos-asks-for-access)). Apple's
  Command Line Tools install from Apple's own window. macOS may also ask before
  an app is replaced when you upgrade it (**App Management**).
- **Windows** may ask you to allow the Git installer. Turning mise on in
  PowerShell can mean allowing your own scripts (`RemoteSigned`), which changes
  your account only. If your organization manages that, or **Controlled folder
  access** protects Documents, Windows can refuse, and powermise tells you.
- **Linux** asks for your password only to install system packages, in your own
  terminal. powermise never sees it.

## 3. Look around

After Welcome, powermise opens on **Home**, with a checklist that ticks itself off:

1. Turn mise on in your terminal, if you skipped it in Welcome.
2. Open **Discover**, pick a tool, and click **Install**. powermise shows the
   exact `mise use -g …` command first, then mise's own output while it runs.
3. Add a project folder. You see what its config does before you trust it, then its
   tools, tasks, and variables on one page. [Projects](/projects/) explains it all.
4. If another version manager installed some versions, **Bring over versions
   you already have** opens **Import**. It also brings over Homebrew packages
   and command-line tools you installed another way, with a dry run before
   anything changes.

**My Tools** shows what's installed and what has an update; **Health** lists
anything that needs attention, with the fix.

The [app tour](/app-tour/) walks through each screen, and powermise tells you when
there's [a new version of itself](/update-or-remove/).

## Try it without installing

The [live demo](/#demo) on the homepage runs the real app in your browser with
pretend data. Nothing it does touches your computer. On a phone the homepage
shows screenshots of each step instead; open it on a larger screen to use the
app.

## Build from source

You'll need [Bun](https://bun.sh) and [Rust](https://rustup.rs). On macOS, also
the Xcode command line tools (`xcode-select --install`); on Linux, the
[Tauri system dependencies](https://tauri.app/start/prerequisites/).

```sh
git clone https://github.com/frankievalentine/powermise.git
cd powermise
bun install
bun run desktop:build
```

The finished app is in `apps/desktop/src-tauri/target/release/bundle/`. To run
it straight from the source instead:

```sh
bun run desktop:dev
```
