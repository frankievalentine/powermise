---
title: How powermise uses mise
description: powermise reads mise's JSON output and changes things only by running mise commands. Here's exactly how.
---

powermise is a window onto mise, not a replacement for it. Four rules keep it
that way.

## 1. mise owns its state

powermise learns what's installed by running mise's JSON commands — `mise ls`,
`mise outdated`, `mise registry`, `mise doctor`, and others — from your home
directory. It changes things only by running mise: `mise use`, `mise upgrade`,
`mise uninstall`, `mise settings set`, and so on. Some of those commands edit your
mise config, as they would in a terminal: `mise use -g` adds a tool to your global
one. powermise doesn't edit those files itself, so mise's own rules (pins, file
layering, trust) always apply.

A few things aren't mise's to do, and powermise shows you those first too:
installing mise, adding the line that turns it on to your shell's startup file, and
taking an MCP server back out of an agent's settings.

## 2. You see every command first

Before a tool is installed, updated, or removed, powermise shows the exact command.
While it runs, you see mise's own output. **Stop** cancels it, including any
downloads mise started. Everyday [Settings](/app-tour/#settings) save right away
instead, and show the command with an **Undo**. The [History](/app-tour/#history)
screen keeps a list of everything that ran.

## 3. Nothing is trusted for you

A project's config can set environment variables and run commands on its own, so
mise asks you to trust it first. powermise keeps that boundary: before
asking, it reads the config itself — without running anything — and shows its
hooks, the files it loads, the variables it sets, and its tasks. It never trusts
a folder on its own. [Projects](/projects/#review-it-before-you-trust-it) shows what
that looks like.

## 4. Your terminal keeps working

There's no powermise database of your tools. Close the app and mise still has
everything; open a terminal and `mise ls` shows what powermise showed you.

## Things to know

### Settings in your shell files

Apps opened from the Dock or Finder don't load `~/.zshrc` or `~/.bashrc`, so
powermise can't see `MISE_*` variables you export there. Put mise settings in
`~/.config/mise/config.toml` (under `[settings]`) and both the app and your
terminals will use them. powermise does add the usual install locations —
`~/.local/bin`, `~/.cargo/bin`, Homebrew — to its own `PATH` so it can find mise.

### Which mise version

- **2026.10 or newer is recommended.** powermise is designed around it, and every
  feature is available.
- **2026.7.18 is the minimum.** Older-but-supported versions work; features that
  need newer mise are switched off with a note saying why.
  AI Setups are one of them: they need 2026.10.

Health shows your version, and **Update mise** when there's a newer one.

### Which config powermise changes

Installing from Discover or a tool page sets your **global** default
(`mise use -g`). Projects that ask for a specific version keep it. On a project's
page, **Add Tool** and environment changes run inside that folder and edit its
own config (`mise use`, `mise set --file …`). See [Projects](/projects/).

Import does the same for a version manager's default you keep checked: it runs
`mise use -g`, which changes your global config.

### Which files powermise writes

A few features need a config file, so powermise writes its own in `conf.d/`,
inside your mise config folder, and shows you the contents first:

| File | From |
| --- | --- |
| `powermise-<name>.toml` | An AI setup, named after it ([more](/ai-setups/terminal/)) |
| `powermise-imported.toml` | [Import](/app-tour/#import) |
| `powermise-macos.toml` | macOS Settings |
| `powermise-system.toml` | Newer versions of the tools macOS ships |
| `powermise-mcp.toml` | MCP Servers |

Delete one and mise stops using it. That doesn't uninstall tools, unlink versions
Import linked, reset macOS settings, or put back a default set with `mise use -g`.
