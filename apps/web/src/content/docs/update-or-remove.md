---
title: Update or remove powermise
description: How powermise updates itself, how to install a certain version, how to remove it, and where it keeps its files.
---

This page is about powermise itself. For mise, use **Update mise** in
[Health](/app-tour/#health); for your tools, see [Updates](/app-tour/#updates).

## Update powermise

powermise looks for a new version each time it opens. When there is one, **Restart
to Update** appears at the bottom of the sidebar. Click it, and powermise downloads
the new version, checks that it's genuine, and opens again.

To check yourself:

- **macOS:** choose **powermise › Check for Updates…** in the menu bar.
- **Windows and Linux:** open **Settings** and click **Check for Updates** under
  **About powermise**.

This works for the macOS app, the Windows setup `.exe`, and the Linux AppImage. The
`.deb`, `.rpm`, and `.msi` don't update in place. For those, install the new version
over the old one:

- **`.deb` or `.rpm`:** run the [install script](/getting-started/#1-install-powermise)
  again.
- **`.msi`:** download the new `.msi` from the
  [latest release](https://github.com/frankievalentine/powermise/releases/latest).

## Install script options

The install script reads a few settings, all optional:

- `POWERMISE_VERSION` installs that version instead of the latest, like `0.1.1`.
- `POWERMISE_LINUX_PACKAGE` picks the Linux package: `deb`, `rpm`, or `appimage`.
- `POWERMISE_INSTALL_DIR` is the folder for `powermise.app` on macOS or the AppImage
  on Linux.
- `POWERMISE_DOWNLOAD_URL` downloads from a copy of the release files somewhere else.

Put them before `sh`, not before `curl`:

```sh
# macOS and Linux
curl -fsSL https://powermise.pages.dev/install.sh | POWERMISE_VERSION=0.1.1 sh
```

```powershell
# Windows (PowerShell)
$env:POWERMISE_VERSION = '0.1.1'; irm https://powermise.pages.dev/install.ps1 | iex
```

## Remove powermise

Removing powermise doesn't touch mise. Your tools, your config, and your projects
stay, and mise works in your terminal as before.

If you added MCP servers to your AI agents, take them out in powermise first (turn
them off in **MCP Servers**, and use **Remove Setup…** on your setups). Otherwise
they stay in your agents' settings.

Then remove the app:

- **macOS:** drag **powermise** from Applications to the Trash.
- **Windows:** open **Settings › Apps › Installed apps** and uninstall
  **powermise**.
- **Linux:** remove the `powermise` package with your package manager, for example
  `sudo apt remove powermise` or `sudo dnf remove powermise`. If the script
  installed the AppImage, delete `~/.local/bin/powermise` and
  `~/.local/share/applications/powermise.desktop`.

## Files powermise keeps

These stay when you remove the app. Delete them if you don't want them.

- **`~/.config/powermise/`** has your project list, History, saved AI setups, and MCP
  server choices. Without it, powermise starts with none of those.
- **`~/.config/mise/conf.d/powermise-*`** are config files powermise wrote for mise
  ([the list](/how-it-works/#which-files-powermise-writes)). Without them, mise stops
  using the tools and settings they name.
- **The line that turns mise on**, in your shell's startup file, if Welcome added it.
  Without it, mise's tools stop working in your terminal.

Both folders move if you set `XDG_CONFIG_HOME`. `POWERMISE_HOME` moves the first
one, and `MISE_CONFIG_DIR` the second.

## What goes online

powermise has no account and collects no usage data. The app itself makes one kind
of request: asking GitHub for powermise's newest version, and downloading it when
you update.

Everything else comes from the programs it runs for you: mise, and sometimes
Homebrew, winget, Git, or an AI agent's own command. They go online to list versions
and download tools, as they do in your terminal. **Work offline** in **Settings**
tells mise not to.

**Check for Problems**, in **Health** and **Updates**, has mise send the names and
versions of your tools to [OSV.dev](https://osv.dev), a public list of security
problems. It runs only when you click it.
