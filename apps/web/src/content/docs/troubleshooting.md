---
title: Troubleshooting
description: Common powermise errors and how to resolve them.
---

A reference for the failures you are most likely to hit, and the exact fix for
each. powermise is unofficial: if something only goes wrong in powermise, report
it on the [powermise issue tracker](https://github.com/frankievalentine/powermise/issues)
rather than to mise.

## The app says "mise not found"

powermise looks for mise on its `PATH`, plus `~/.local/bin`,
`~/.local/share/mise/bin`, `~/.cargo/bin`, and Homebrew's folder. On Windows it
looks where winget, Scoop, and mise's own installer put it. If you installed mise
somewhere else on macOS or Linux, symlink it into `~/.local/bin`:

```sh
ln -s "$(command -v mise)" ~/.local/bin/mise
```

## Tools install in the app but not in my terminal

mise isn't turned on in your shell. Click **Turn It On** in Home's checklist and
powermise adds the line to your shell's startup file, after showing it to you. Or
copy the line from **Health** and add it yourself. Then open a new terminal.

## A project page is empty or shows an error

- **It says mise hasn't trusted this folder yet.** Review what's in the config, then
  click **Trust Folder…**. See
  [Review it before you trust it](/projects/#review-it-before-you-trust-it).
- **It says "a config file here isn't trusted yet".** One file in the folder, or a
  folder above it, still needs trust. In a terminal there, `mise trust --show` lists
  which.
- **macOS won't let powermise read it.** Turn the folder on in **System Settings ›
  Privacy & Security › Files and Folders**, under powermise. See
  [When macOS asks for access](/projects/#when-macos-asks-for-access).
- **It says the folder no longer exists.** It was moved or deleted. Click **Remove
  from List** and add it again from its new place.
- **Terminal doesn't open** (Linux). powermise tries your system's default terminal,
  GNOME Terminal, Konsole, Xfce Terminal, and xterm. Install one of those.

## powermise won't update itself

The `.deb`, `.rpm`, and `.msi` don't update in place. Install the new version over
the old one: see
[Update or remove powermise](/update-or-remove/#update-powermise).

## An install fails with a GitHub rate limit

Many tools download from GitHub releases, which allows only 60 anonymous
requests an hour. Open **Health** → **GitHub downloads**: it shows whether mise
has a token, and can borrow your GitHub CLI login (`gh auth login` first) or
Git's saved GitHub login.

From a terminal, check which token mise is using:

```sh
mise token github
```

A `GITHUB_TOKEN` exported in `~/.zshrc` only reaches mise in the terminal, not
the app. mise can also sign in natively with `mise token github --oauth`, but
that needs a GitHub App of your own (`github.oauth_client_id`); see
[GitHub tokens](https://mise.jdx.dev/dev-tools/github-tokens.html).

## My mise settings are ignored in the app

Apps opened from the Dock don't read `~/.zshrc`, so exported `MISE_*` variables
don't reach powermise. Move them to `[settings]` in `~/.config/mise/config.toml`.
See [How powermise uses mise](/how-it-works/#settings-in-your-shell-files).

## Health says my mise is too old, or recommends an update

Click **Update mise** on the Health screen. It uses `mise self-update`, or
Homebrew, winget, or Scoop if one of those installed mise. If you see **How to
Update** instead, mise came another way, and it says what to run. powermise
needs mise 2026.7.18 or newer and recommends 2026.10 or newer; on versions in
between it works, with a few newer features switched off.

## AI Setups

### Apply is greyed out

AI Setups need mise 2026.10 or newer, because they rely on mise's `conf.d`
folder and `mise bootstrap --only`. The setup's page says which version you
have; update mise from **Health**. In the setup editor it's also greyed out until
the setup has a name and an agent, and while **Preview for** is on another
platform.

### The setup page says "your config wins"

Your own mise config pins the same tool, and mise uses your version — the
setup never overrides it. That's expected. To use the setup's version instead,
remove the tool from your config (`mise unuse -g <tool>`, or edit
`~/.config/mise/config.toml`).

### Apply also installs things that aren't in the setup

`mise bootstrap` installs everything your mise config asks for, including
`[bootstrap.packages]` in your own config. The review sheet lists those before
you apply. If you don't want them, remove them from your config first.

### A package fails to install

The output names the package manager that failed. Common causes:

- **Homebrew's folder isn't ready** (Linux, WSL): mise installs Homebrew packages
  itself, but making the folder needs your password once. Click **Apply in
  Terminal**. See
  [Platforms](/ai-setups/targets/#linux-and-wsl-the-one-time-homebrew-setup).
- **winget isn't available** (Windows): install **App Installer** from the Microsoft
  Store, then apply again.
- **apt needs your password** (Linux): click **Run in Terminal** in the review, or
  run the apply command yourself, where `sudo` can ask for it:

```sh
mise bootstrap --yes --only packages,tools
```

### An AI agent can't be picked for this platform

Some agents don't support every platform, or need a tool with no provider
there. The [harness reference](/ai-setups/harness-reference/) lists where each
one works.

### I removed a setup, but its tools are still installed

Removing a setup deletes its mise config file; what it installed stays. Click
**Clean Up Unused Tools** after removing, or run `mise prune --tools`. Remove
packages with their package manager (`brew uninstall`, for example).

### I edited the generated file and my changes disappeared

`conf.d/powermise-<name>.toml` is rewritten whenever the setup is applied. Put
your changes in your own `~/.config/mise/config.toml` — it takes precedence.
