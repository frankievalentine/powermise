---
title: App tour
description: Every screen in the powermise desktop app, and the mise command behind each action.
---

Before powermise installs, removes, or changes a tool, it shows the mise command
it will run. Confirm it, and mise's output appears as it runs; you can stop it at
any time. When it finishes, every screen refreshes from mise. The one place that
doesn't ask first is the everyday part of [Settings](#settings), where a change
saves right away and has an **Undo**. A form you've just filled in, like a task's or
a new variable's, starts when you click its button.

## Keyboard shortcuts

| Keys | What they do |
| --- | --- |
| **⌘K** (Ctrl+K) | Search pages, tools, projects, setups, and settings |
| **⌘F** (Ctrl+F) | Jump to the search box on the page you're on |
| **Esc** | Close a sheet or the search |

## Welcome

The first time powermise opens, Welcome fills the window. It looks at your
computer first, then goes through only what's missing, one step at a time. Each
step shows exactly what it will do before you click, and the output while it
runs. Everything after mise itself can be skipped and done later from
[Health](#health).

1. **Install mise**, or update it if it's too old. macOS and Linux use mise's
   own installer (`curl https://mise.run | sh`), which goes in `~/.local/bin`
   and needs no password, or Homebrew. Windows uses winget or Scoop.
2. **Switch it on in your terminal.** powermise shows the line and the file it
   goes in, and adds it when you click. Nothing already in the file changes, and
   the line is never added twice:

   | Shell | File |
   | --- | --- |
   | zsh | `~/.zshrc`, or in `$ZDOTDIR` if you set it |
   | bash | `~/.bashrc`; on macOS, also the login file Terminal reads |
   | fish | `~/.config/fish/config.fish` |
   | PowerShell | `profile.ps1`, for both Windows PowerShell and PowerShell 7 |

   For Nushell you get a command to copy, and for other shells a link to mise's
   guide. On Windows, PowerShell may first need to allow startup scripts; that's
   its own step, and changes your account only.
3. **Get git and the build tools**, if they're missing: Apple's Command Line
   Tools, Git for Windows, or your Linux distribution's compiler and make.
4. **Keep the versions you have** from nvm, nodenv, pyenv, uv, Homebrew, fnm,
   Volta, n, nvm for Windows, rbenv, RVM, chruby, goenv, or asdf. mise uses them
   without downloading them again, and that manager's default becomes your mise
   default unless mise already has a newer one. [Import](#import) does the same
   one at a time.
5. **Sign in GitHub downloads** (optional) with your GitHub CLI login. See
   [Health](#health).

![Welcome's terminal step: the line powermise will add to the shell's startup file, before it adds it](../../assets/app-tour/welcome.png)

## Home

Where the app opens once Welcome is done. A **Get started** checklist ticks itself off as you go —
turn mise on in your terminal, install your first tool, add a project, bring over
versions from other managers, sign in GitHub downloads, set up AI agents — and
**At a glance** shows your tools and updates, health, projects, and AI setups,
with recent changes below. Press **⌘K** (Ctrl+K) anywhere to search pages, tools,
projects, setups, and settings at once.

Once the checklist is done (or hidden), **Worth a look** takes its place: what
Health found, projects missing tools their config asks for, and updates, with
major ones named. When there's nothing, it says so.

![Home, with the getting-started checklist and an at-a-glance summary of tools, health, projects, and AI agents](../../assets/app-tour/home.png)

## My Tools

Every tool mise manages on this computer:

- **In use** — tools a config file asks for, with the active version. One set
  somewhere other than your global config (`~/.config/mise/config.toml`) says where.
- **Installed, not in use** — older versions nothing asks for anymore.

![My Tools, listing each installed tool, its version, and where it's set](../../assets/app-tour/my-tools.png)

An arrow points to a newer version when there is one (`22.20.0 → 24.11.0`). Click a tool to open its page.

**Clean Up…** lists installed versions no config uses — not your global config,
a project, or an AI setup — with the disk space each takes, and deletes them.

Reads: `mise ls --json`, `mise outdated --bump --json`, `mise ls --prunable --json`
· Runs: `mise prune --tools --yes`

## Discover

Every tool in the [mise registry](https://mise.jdx.dev/registry.html), most
popular first — ranked by how often developers install each one (Homebrew's
public install counts for the past year). **Popular** shows the top tools, and
the category chips narrow the list: languages, package and build tools, cloud
and DevOps, containers and Kubernetes, databases, command-line essentials,
editors, AI, media, and mobile. Search matches names, aliases, and descriptions.

![Discover, showing the mise registry's most popular tools and its categories](../../assets/app-tour/discover.png)

- **System utilities** (macOS and Linux) — everyday tools mise doesn't version,
  like wget, tree, htop, gnupg, and rsync, installed as system packages
  (`mise bootstrap packages use -g brew:wget`; apt on Linux, in your terminal so
  it can ask for your password).
- **Also available** — search finds popular tools from other ecosystems, like
  `pipx:httpie` or `gem:fastlane`.
- Anything else mise can install, search by full name — `npm:prettier`,
  `github:cli/cli`, `cargo:ripgrep` — and open it like any other tool.

Reads: `mise registry --json`, `mise backends ls`, `mise bootstrap status --json`

## Tool pages

- **Install / Change version** — pick a version (latest by default) and install
  it as your default everywhere. Projects can still ask for their own version.
- **On this computer** — each installed version and where it's used. Remove a
  tool from your global config, or uninstall a version that nothing uses.
- **Details** — where mise installs it from (the source it actually uses is
  highlighted), how it checks downloads (checksums, GitHub attestations, SLSA,
  signatures), tool options, aliases, the homepage, and release notes. On mise
  2026.10+, **Update automatically** lets mise upgrade that global tool in the
  background (`mise config set --global tools.<tool>.auto_update true`).

If mise's registry says a tool has been replaced, its page says so and links to the
tool to use instead (mise 2026.12.9+).

![Node's tool page: change version, installed versions, and where it installs from](../../assets/app-tour/tool-page.png)

| Action | Command |
|---|---|
| Install or switch version | `mise use -g <tool>@<version>` |
| Upgrade to the newest | `mise upgrade --global --bump <tool>` |
| Remove from global | `mise unuse -g <tool>` |
| Uninstall one version | `mise uninstall <tool>@<version>` |

Reads: `mise ls-remote --json <tool>`, `mise tool --json <tool>`

**Version aliases** lists names you can use instead of a version (`node@lts`),
and adds your own to the global config (`mise tool-alias set node work 22`).

Each tool page also has **Link a Folder…**: point mise at an install made
outside it — built by hand or by another tool — and it uses that copy as a
version (`mise link`).

## Updates

The **Updates** tab of My Tools.

![Updates, with newer versions of tools, Homebrew packages, apps, and fonts, routine and major apart](../../assets/app-tour/updates.png)

Everything with a newer version — including tools pinned to an exact version,
which a plain `mise outdated` leaves out. Upgrading a pinned tool moves the pin
in your config to the new version.

- **Routine updates** — global tools with a newer version that shouldn't break
  anything.
- **Major versions** — moves that can change how your projects behave, like Node
  22 to 24, upgraded one at a time. A new minor version counts too for Python,
  Ruby, PHP, and Lua, and for tools still at 0.x.
- **Homebrew packages** (macOS and Linux), **Apps**, and **Fonts** (macOS) —
  what Homebrew installed, and what mise installed from Homebrew's catalog.
- **Each project** you've added — what its own config asks for, upgraded in
  that project's config (`mise upgrade --no-global --bump <tool>…`, run in
  the folder). Major versions are marked.
- **Automatic updates** (mise 2026.10+) — switches for upgrading global tools
  (`tool_update.global_auto`) and mise itself (`self_update.auto`) in the
  background. Tools stay within the versions your config asks for. The switch for
  mise isn't there when a package manager installed it.

**Upgrade** at the top does the routine tools, packages, and apps together. It
leaves major versions, projects, fonts, anything you held back with `brew pin`,
and apps that need your password. **Check Again** looks for newer
versions now.

### Homebrew packages, apps, and fonts

Whoever installed something has to upgrade it: mise leaves an app Homebrew
installed as it is, and Homebrew doesn't see an app mise installed. powermise
asks both, marks the ones **Installed by mise**, and runs the right command for
each.

- Homebrew may quit an app that's open while it replaces it, so save your work
  first.
- Some apps, like Tailscale, come with an installer that asks for an
  administrator password. Those open in your terminal, one at a time; powermise
  never sees the password.
- Fonts have their own **Upgrade** button and aren't in the update count. Nerd
  Fonts all share one version number, so each release downloads every one you
  have again.
- Homebrew and mise can't tell when an app or font without a version number has
  a newer copy, so those aren't listed. Reinstall one to refresh it.
- Mac App Store apps aren't listed; the App Store updates those.
- Packages mise installed with apt, winget, Scoop, or another manager aren't
  listed yet. `mise bootstrap packages upgrade` upgrades those.

Commands: `brew upgrade --formula <name>…`, `brew upgrade --cask <name>…`, and
`mise bootstrap packages upgrade --yes brew-cask:<name>…` for mise's own.

For tools: `mise upgrade --global --bump <tool>…`, `mise upgrade --no-global
--bump <tool>…` in a project. mise older than 2026.10.7 has no `--global`, so
there powermise leaves it out; before 2026.10.22, `--no-global` was `--local`,
and powermise uses that instead.

## History

Open it with the clock button in the toolbar.

![History, listing the commands powermise ran, each with its result and a copy button](../../assets/app-tour/history.png)

Every command powermise has run to change something, kept between launches (the
newest 500), with how long it took and whether it worked. Copy any of them to run
it yourself. History keeps the commands, not what they printed.

## Projects

Each folder you add gets its own page: the tools it needs and whether you have
them, its tasks, its variables, and its config files. Add one with **+** next to
**Projects** in the sidebar, or drop the folder on the window. powermise never
scans your disk; it only shows folders you add.

![A project's page, with its tools, tasks, and environment](../../assets/app-tour/projects.png)

- **See what it does before you trust it.** For a new folder, powermise reads the
  config without running anything and shows its hooks, files, variables, and
  tasks. Then you decide (`mise trust`).
- **Install Missing** gets every tool the project asks for (`mise install`), and
  **Add Tool** adds one to it (`mise use`).
- **Tasks** run from a form made from their arguments (`mise run`), or again each
  time files change (`mise watch`).
- **Environment** shows each variable and the file that sets it, with secrets
  hidden.
- **Config files** has the lockfile, single-value edits, and files mise can write
  for you, like a GitHub Actions workflow.

**[Projects](/projects/) has the full guide.**

## Import

**Import** in the sidebar, there while another version manager still has
something to bring over (and always at **This Computer › Import…**), brings over what you
already have, in one list you can check before anything changes:

- **Version managers** — nvm, nodenv, pyenv, uv, and Homebrew (`mise sync`);
  fnm, Volta, n, nvm for Windows, rbenv, RVM, chruby, goenv, and asdf (`mise
  link`), with each manager's default as your mise default if **Make …
  the default** is checked. It starts unchecked when mise already uses a newer
  version, so importing never moves you back.
- **Command-line packages** — `npm -g`, pipx, `uv tool`, `cargo install`,
  Ruby gems that install commands, and asdf-style default-package files (`~/.default-npm-packages`, `-python-`,
  `~/.default-gems`, which mise is retiring), as mise tools.
- **Homebrew** — formulas you installed yourself, casks, and every Brewfile
  (`~/Brewfile`, `~/.Brewfile`, `~/.config/homebrew/Brewfile`, or **Add a
  Brewfile…**). Formulas mise has as its own tools become mise tools; the rest
  become `brew:` and `brew-cask:` packages, tap-qualified where needed.
- **Mac App Store** — apps from `mas list` and your Brewfile's `mas` lines.
- **winget and Scoop** (Windows) — what `winget export` lists and Scoop's
  installed apps, or a `winget export` / `scoop export` file from another PC
  (**Add an Export File…**). Tools mise has itself become mise tools; the rest
  become `winget:` and `scoop:` packages.
- **Chocolatey** (Windows) — installed packages or a `packages.config`. Only the
  ones mise has as its own tools come over; the rest are listed so you know to
  keep them. (mise 2026.10.20 and newer can install Chocolatey packages, but
  powermise doesn't use that yet.)
- **Installed another way** — install scripts, `go install`, Snap, and so on.

![Import, grouping what was found by source with what each becomes in mise, and Dry Run and Review & Import](../../assets/app-tour/import.png)

Brewfile and export-file entries are checked to start; things only found
installed aren't.
Each row says what it becomes in mise and whether it's already installed.
**Dry Run** runs `mise install --dry-run` and `mise bootstrap packages apply
--dry-run` for your picks. mise has no dry run for linking versions, so for
version managers it lists the exact `mise sync`, `mise link`, and `mise use -g`
commands Import would run, without running them. **Review & Import…** shows the
file powermise writes — `conf.d/powermise-imported.toml`, its own, which it adds
to on later imports — and every command in full, then links versions, sets
defaults, and installs only what isn't here yet.

When it's done you get a summary of what changed. If the version manager you
imported from is still turned on in your shell startup files, it shows the exact
line to remove. powermise doesn't edit those files for you.

To undo an import, delete that file so mise stops using what it lists. Linked
versions and defaults aren't in it: remove those with `mise uninstall
<tool>@<version>`, which removes mise's link, and `mise unuse -g <tool>`.

Imported `brew:` formulas also get their folders on
your PATH (`[env] _.path`, for example `/opt/homebrew/opt/jq/bin`), since mise
installs formulas without adding them. What Homebrew already installed stays
Homebrew's; on your next Mac, `mise bootstrap` installs it all without
Homebrew (and on Windows, through winget and Scoop).

## Health

Health leads with **Needs attention** — only what's wrong, each with its fix —
and keeps the rest under **More details**:

- **mise** — your version, the minimum powermise needs, and an update button
  when a newer mise is out. **Update mise** runs `mise self-update`, or the
  package manager that installed mise (`brew upgrade mise`, `winget upgrade`, or
  `scoop update mise`). If mise came another way, **How to Update** says what to
  do.
- **Developer basics** — mise's Node, Python, Ruby, and Go come ready-built,
  but git, and anything that compiles (gems and npm packages with native code,
  `cargo install`), needs more:
  - **macOS:** Apple's Command Line Tools. **Install…** opens Apple's own
    installer (`xcode-select --install`).
  - **Linux:** a C compiler, make, git, and curl. **Install in Terminal…** runs
    `mise bootstrap packages apply --update` with your distribution's packages
    (`apt:build-essential`, `dnf:gcc`, `pacman:base-devel`, …) in your
    terminal, where `sudo` can ask for your password.
  - **Windows:** Git for Windows (`winget:Git.Git` through mise), and
    PowerShell's script policy. Windows ships with `Restricted`, which skips
    `$PROFILE` — and the line that turns mise on with it. **Allow Profile
    Scripts** sets `RemoteSigned` for your account
    (`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`). When your
    organization sets the policy, Health says so instead.
- **Your shell** — whether mise is activated. If it isn't, powermise shows the
  line to add to your shell's startup file. Health doesn't edit that file; the
  [Welcome](#welcome) step does it for you, and Home's checklist has it too until
  mise is on.
- **Problems mise found** and the **config files** it reads.
- **GitHub downloads** — whether mise has a GitHub token (masked), and two ways
  to give it one you already have: your GitHub CLI login
  (`github.credential_command = "gh auth token"`) or Git's saved login
  (`github.use_git_credentials`).
- **Other version managers still turned on** — a line in `.zshrc`, `.bashrc`,
  `.profile`, fish's `config.fish`, a PowerShell profile, or Nushell's `env.nu`
  or `config.nu` that starts nvm, pyenv, rbenv, asdf, fnm, Volta, or another
  manager, which fights mise over `PATH`. Health shows the file and line
  to remove once your versions are brought over; it won't edit the file for you.
- **Bring over what you already have** — a link to [Import](#import) when it
  finds something.
- **Shims** — when mise's shims are on your PATH, what they're for and
  **Rebuild Shims** (`mise reshim`).
- **Plugins** — legacy asdf and vfox plugins, when any are installed. A plugin
  named like one of mise's built-in tools (node, python, go, …) replaces mise's
  own installer for it; Health flags it, and **Use Built-In** adds
  `[tool_alias] <tool> = "core:<tool>"` to your global config so mise's
  installer is used again. The plugin stays installed.
- **Trusted folders** — every folder or file mise trusts, with **Revoke**
  (`mise untrust`), and configs it was told to ignore.
- **Disk space** — installed tools and the download cache, with **Remove Old**
  (`mise cache prune`) and **Clear All** (`mise cache clear`), plus unused
  versions and **Clean Up…**.

![Health, leading with what needs attention and its fix](../../assets/app-tour/health.png)

### Security

**Check for Problems** looks up your global tools, and the tools of every project you
trust, in [OSV.dev](https://osv.dev), a public list of known security problems
(`mise audit`, mise 2026.11.12+). Each affected tool shows how serious its worst
problem is, a **Details** list with a link to each one, and an upgrade button when
there's a newer version. The newer version can have known problems too, so check again
after upgrading.

It sends the names and versions of those tools to OSV.dev, so it runs only when you
click. OSV.dev doesn't cover every tool; powermise names the ones it couldn't check.
The same check is on [Updates](#updates).

A dot next to **Health** in the sidebar means something needs attention:
amber for warnings, red when something is broken.

Reads: `mise doctor --json`, `mise version --json`, `mise token github`, `mise audit --json`

## This Computer

What your global mise config sets up on this computer beyond tools — system
packages, dotfiles, Git repositories, services, macOS settings, and more — from
its `[bootstrap]` and `[dotfiles]` sections, with the state of each item.

![This Computer, with system packages, dotfiles, and settings mise bootstrap manages](../../assets/app-tour/this-computer.png)

- **Preview** shows what applying would change, without changing anything
  (`mise bootstrap --dry-run`); **Apply All…** sets it up (`mise bootstrap --yes`).
  Each part also has its own **Preview** and **Apply…** (`--only dotfiles`, for example).
- **Linked to your dotfiles** and **Config folders** (mise 2026.10+) — add your
  apps' settings to mise. See below.
- **Dotfile history** (mise 2026.10+) — checkpoints of the files mise tracks,
  **Save Checkpoint** (`mise dotfiles save`), and syncing with a Git repository
  (`mise dotfiles origin set <url>`, then `mise dotfiles sync`). Recent
  checkpoints can be previewed and rolled back to (`mise dotfiles rollback --to
  <id> --all`); mise records the state before a rollback, so **Undo Latest**
  (`mise dotfiles undo`) reverses it. **Resolve Conflicts** opens
  `mise dotfiles conflicts` in your terminal app.

Steps that need an administrator password (like apt packages) are best run from
a terminal: `mise bootstrap --yes`.

### Config folders

Keep your apps' settings in one dotfiles folder (`~/.dotfiles`, or your
`dotfiles.root` setting), so you can back them up and use them on another
computer. powermise looks in two places:

- **Linked to your dotfiles** — files and folders in your home folder or
  `~/.config` that already link to the same place in your dotfiles folder, for
  example with GNU Stow. **Add…** only records them in your global mise config;
  nothing moves.
- **Config folders** — what's in `~/.config` itself. Tick the ones you want, and
  mise moves each into your dotfiles folder and leaves a link in its place.

On Windows, only folders are listed, because mise copies single files there
instead of linking them unless Developer Mode is on. Apps that keep their
settings in `AppData`, such as Neovim and Zed, are listed too.

Both run `mise dotfiles add --mode symlink <path>`. Apps powermise recognizes
start ticked. These don't:

- Folders that **may hold sign-ins**, such as the GitHub CLI's. powermise goes by
  the names of the folder and its files, and doesn't open them, so check a folder
  yourself before you put your dotfiles online.
- Folders that are Git repositories of their own. A dotfiles repository won't
  include their files.

Some can't be added from here: a folder your dotfiles folder already has a copy
of (mise would replace that copy without asking), one with links to files
outside it, and one too big to check. `~/.config/mise` isn't listed.

To take a folder back out, delete the link, move the folder back from your
dotfiles folder, and remove its line from `[dotfiles]` in
`~/.config/mise/config.toml`.

On a new computer, get your dotfiles folder and your mise config there first.
Then **Apply…** under Dotfiles makes the links. If your mise config is inside a
linked `~/.config`, make that first link yourself.

### macOS Settings

On a Mac, **macOS Settings** offers the settings catalogued at
[macos-defaults.com](https://macos-defaults.com) — Dock, Finder, Desktop,
keyboard, trackpad, mouse, Mission Control, menu bar clock, screenshots, and
apps like Safari, TextEdit, and Activity Monitor — each with its current value
and the documented choices (or a custom value). Your choices go into one file,
`~/.config/mise/conf.d/powermise-macos.toml`:

```toml
[bootstrap.macos.defaults."com.apple.dock"]
autohide = true
tilesize = 36
```

**Apply** runs `mise bootstrap --yes --only macos-defaults`, which writes them
with `defaults write`. Apps like the Dock and Finder show a change only after
they relaunch; **Relaunch** runs `killall Dock` (or the app named). Choosing
**Leave as is** stops managing a setting — its value stays. Needs mise 2026.10.

Reads: `mise bootstrap status --json`, `mise dotfiles status --json`

### Newer system tools

macOS ships old versions of some tools and never updates them: git (Apple's
build), bash 3.2 from 2007, make 3.81, curl, and Ruby 2.6. On an Apple Silicon
Mac, **Newer system tools** shows the version you have next to the current one.
**Use Newer** (or **Use All Newer**) shows the file powermise writes before it
writes it, `~/.config/mise/conf.d/powermise-system.toml`:

```toml
[bootstrap.packages]
"brew:curl" = "latest"
"brew:git" = "latest"

[env]
_.path = ["/opt/homebrew/opt/curl/bin", "/opt/homebrew/opt/git/bin"]
```

mise installs the Homebrew packages itself (`mise bootstrap packages apply`) —
Homebrew doesn't have to be installed — and `_.path` puts each one's own folder
ahead of macOS's in every terminal where mise is turned on, with no edits to
`.zshrc`. mise doesn't put Homebrew formulas on your PATH on its own, and the
`opt` folder works for curl too, which is keg-only (Homebrew never links it
into `/opt/homebrew/bin`). It isn't all of `/opt/homebrew/bin`: `_.path` goes
ahead of your mise tools, and that folder also holds Homebrew's copies of the
formulas' dependencies — its `python3` or `node` — which would shadow them.
Files written by an older powermise that list `/opt/homebrew/bin` lose it the
next time powermise rewrites them. Ruby comes
over as a mise tool instead (`mise use -g ruby@latest`). macOS's own copies
stay where they are; delete the file to go back to them. Apps opened from the
Dock or Finder don't read your shell, so they keep seeing macOS's versions.

## Settings

One page. The settings most people need come first, in plain words and grouped by
what they're for — installing tools, updates, projects, languages — each with
the control that fits: a switch, a number, a choice, or a list you pick from
(tools you have installed, or folders from the folder picker). One that
isn't at mise's default says whether you, a project, or an AI setup changed it,
with **Reset**; point at a row to see mise's own name for it. Changes save right away; the row shows the exact command
(`mise settings set auto_install false`) with **Undo**, and every change is in
[History](#history). Search finds everyday words too: "nvmrc", "offline", "update".

![Settings, with everyday mise settings in plain words](../../assets/app-tour/settings.png)

| Group | What's there |
| --- | --- |
| **Installing tools** | Install missing tools on their own, how many at once, the network timeout, working offline |
| **Updates** | Keep your tools, and mise itself, up to date in the background |
| **Projects** | Version files from other tools, always-trusted folders, tools to ignore, and what your terminal says when you enter a project |
| **Languages** | Corepack for Node.js, and Python virtual environments |
| **Other** | mise's experimental features |

On Windows and Linux, **About powermise** shows your version and checks for a newer
one. On a Mac that's in the **powermise** menu.

**Advanced settings**, folded away below, lists everything else by mise's own
setting name — never the ones above again — grouped as mise groups them, with
**Changed** to show only what you've set. Changes there show the command and ask
first. A search that only matches an advanced setting opens it.

Reads: `mise settings ls --all --json-extended`

## AI Setups

The **AI Setups** section of the sidebar. Browse coding
agents like Claude Code, Codex, and Cursor, then build a setup that installs
everything they need. See [AI Setups](/ai-setups/).

![AI Setups › Browse, the catalog of AI coding agents](../../assets/app-tour/ai-agents.png)

**MCP Servers** turns servers on agent by agent, including official ones from
companies like GitHub, Linear, Notion, and Stripe, adds your own, and shows
what each agent's settings list right now. See [MCP servers](/ai-setups/#mcp-servers).
**Plugins** and **Skills**, beside it, show what each agent already has and what you
can add. See [Skills](/ai-setups/#skills).

![MCP Servers, with a button per agent for each server](../../assets/app-tour/mcp-servers.png)

![A saved AI setup, showing its agents and what's installed on this computer](../../assets/app-tour/ai-setup.png)
