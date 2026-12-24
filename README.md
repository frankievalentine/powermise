# powermise

An unofficial desktop companion for [mise](https://mise.jdx.dev): see every tool
mise manages, install the version you want, keep everything up to date, and check
your setup's health — from one window, on macOS, Windows, and Linux. Every action
shows the exact mise command it runs.

powermise isn't made by or affiliated with the mise project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/powermise-dark.png">
  <img alt="powermise's Discover screen: the mise registry by category, most popular first, with installed tools marked" src=".github/assets/powermise-light.png">
</picture>

**[Website and docs](https://powermise.pages.dev)** ·
**[Live demo](https://powermise.pages.dev/#demo)** ·
**[Download](https://github.com/frankievalentine/powermise/releases/latest)**

## Install

```sh
# macOS and Linux
curl -fsSL https://powermise.pages.dev/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://powermise.pages.dev/install.ps1 | iex
```

Or download an installer from the
[latest release](https://github.com/frankievalentine/powermise/releases/latest):
a universal `.dmg` for macOS, a setup `.exe` or `.msi` for Windows, and an
AppImage, `.deb`, or `.rpm` for Linux (x64 and ARM).

**Releases aren't code-signed yet**, so the first launch of a downloaded
installer takes one extra step (the install script skips it on macOS):

- **macOS** — click **Open Anyway** in **System Settings › Privacy & Security**,
  or run `xattr -dr com.apple.quarantine /Applications/powermise.app`.
- **Windows** — if SmartScreen appears, click **More info**, then **Run anyway**.
  Smart App Control, on some Windows 11 PCs, can block powermise with no way to
  allow it, [even with the install script](https://powermise.pages.dev/getting-started/#opening-it-the-first-time).
- **Linux** — `.deb` and `.rpm` install normally; an AppImage needs `chmod +x`
  and FUSE 2.

More in [Getting started](https://powermise.pages.dev/getting-started/#opening-it-the-first-time).

If you don't have mise yet, powermise installs it the first time it opens.

## What it does

- **My Tools and Updates** — every tool and version, where it's set, what's
  outdated (even past your pins), and what nothing uses anymore. Upgrades Homebrew
  packages, apps, and fonts too.
- **Discover** — the whole mise registry, most popular first, by category.
- **[Projects](https://powermise.pages.dev/projects/)** — a page for each folder:
  the tools it needs, its tasks (run from a form built from their arguments), its
  variables and config files, and a review of what its config does before you trust
  it.
- **Import** — bring over versions from nvm, pyenv, and other version managers,
  Homebrew and your Brewfile, winget and Scoop, and global packages, with a dry
  run of the installs and every link and default command listed first.
- **Health** — `mise doctor` in plain language, developer basics (Command Line
  Tools, build tools, Git for Windows), shell setup for zsh, bash, fish,
  PowerShell, and Nushell, and a check for known security problems in your tools.
- **This Computer** — `mise bootstrap`: system packages, config folders and dotfile
  history, macOS settings, and newer versions of the tools macOS ships.
- **AI Setups** — install AI coding agents (Claude Code, Codex, ChatGPT, Amp, and more),
  their MCP servers, plugins, and skills, through mise.

The [app tour](https://powermise.pages.dev/app-tour/) walks through every screen.

## How it works

There's no powermise CLI — mise is the CLI. powermise reads mise's `--json`
output and changes things only by running mise's own commands, shown before they
run and streamed while they do. Some of those commands change your mise config:
installing a tool, or keeping an imported default, runs `mise use -g`. What
powermise writes itself goes in files of its own under `conf.d/` (an AI setup,
an import, MCP servers, macOS settings), which you can read and delete. Deleting one stops
mise from using it; tools already installed, versions already linked, and
defaults already set stay until you remove them. See
[How powermise uses mise](https://powermise.pages.dev/how-it-works/).

## Development

You'll need [Bun](https://bun.sh) and [Rust](https://rustup.rs) — on macOS, also
Apple's Command Line Tools; on Linux, the
[Tauri system dependencies](https://tauri.app/start/prerequisites/).

```sh
bun install
bun run desktop:dev   # the desktop app, with hot reload
```

| Command | What it does |
| --- | --- |
| `bun run desktop:dev` | Runs the desktop app from source |
| `bun run desktop:ui` | Serves the app's UI alone in a browser at `localhost:1420`, with pretend data |
| `bun run desktop:build` | Builds the app and its installers |
| `bun run web:dev` | Runs the website and docs at `localhost:4321` |
| `bun run web:build` | Builds the website (and the demo it embeds) |
| `bun run web:deploy` | Builds and publishes the website to Cloudflare Pages |
| `bun run test` | Runs every Rust test |
| `bun run check` | Formatting, clippy, and type checks across the repo |
| `bun run fmt` | Formats the Rust code |
| `bun run release:version <x.y.z>` | Sets the version everywhere, ready to tag a release |

### Layout

| Path | What's there |
| --- | --- |
| `apps/desktop` | The Tauri v2 app: React UI in `src/`, Rust backend in `src-tauri/` |
| `apps/web` | The website and docs (Astro and Starlight) |
| `crates/powermise-mise` | Reads mise's JSON output and builds mise commands |
| `crates/powermise-setups` | Compiles AI setups into mise config, and the files powermise owns |
| `crates/powermise-domain`, `-registry`, `-compiler`, `-state` | The catalog's types, loading, compilation, and generated-file handling |
| `catalog/profiles` | The curated AI agents, tools, MCP servers, and plugins |
| `scripts` | Release, screenshot, and catalog helpers |
| `docs` | [The roadmap](docs/ROADMAP.md) and [the release process](docs/RELEASE.md) |

## More from me

I build open source tools for running your own stack and working with coding agents.

- [Runyard](https://github.com/frankievalentine/runyard): a self-hosted dashboard for GitHub and Forgejo CI runners
- [Deku](https://github.com/frankievalentine/deku): a lightweight platform for running apps on your own server
- [powerhouse](https://github.com/frankievalentine/powerhouse): your team's AI agents, self-hosted on Cloudflare
- [Scrollback](https://github.com/frankievalentine/Scrollback): your coding-agent sessions in one place

## Logos

Logos in the app come from [Simple Icons](https://simpleicons.org) and belong to their owners; showing one doesn't mean its owner endorses powermise. Some are drawn in the app's text color so they stay readable. These ask for credit:

- [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/): Android, Git
- [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): PureScript, Solidity, Yarn
- [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/): Ruby
- [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/): Neovim
- [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): OpenBao, Pandoc, PHP, Rust, Zig, Zola

## License

[MIT](LICENSE)
