---
title: Projects
description: See a project's tools, tasks, and environment in one window, review what its config does before you trust it, and run its tasks from a form.
---

Most projects need a certain Node or Python, a few command-line tools, some
environment variables, and a handful of commands everyone runs. mise keeps all of
that in a `mise.toml` in the project's folder. **Projects** shows you that file as
a page: what the folder needs, what's missing, and what you can run.

It's most useful when you:

- **Open a project for the first time.** See what its config does before anything
  runs, then install every tool it asks for with one click.
- **Come back to one after a while.** Its tasks are listed with what they do, so
  you don't have to remember the commands.
- **Wonder why a version or variable is what it is.** Each one says which file set
  it.

![A project's page, with its tools, tasks, environment, and config files](../../assets/app-tour/projects.png)

You can try it in the [live demo](/#demo): choose **web-app** or **infra** in the
sidebar.

## Add a project

Click **+** next to **Projects** in the sidebar and choose the folder, or drop one
or more folders on the window. The folder doesn't need a mise config yet; you can
[add its first tool](#tools) from its page.

powermise never scans your disk, so only folders you add are listed, the most
recently opened first. **⌘K** (Ctrl+K on Windows and Linux) finds them by name or
path.

**Remove from List**, at the bottom of a project's page, takes the folder out of
the sidebar. Nothing in the folder changes. If you move or delete a folder, its
name gets a dot in the sidebar, and its page offers the same button.

### When macOS asks for access

macOS asks before an app reads some places: Documents, Desktop, Downloads, and
external or network drives. If your project is in one of them, macOS asks the first
time powermise reads it. Choose **Allow**, or the page can't show the project. A
folder somewhere else, like `~/code`, doesn't ask.

If you said no, turn it on in **System Settings › Privacy & Security › Files and
Folders**, under powermise.

This is separate from mise's trust, below. macOS decides whether powermise can
read the folder. Trust decides whether mise may use the config inside it.

## Review it before you trust it

A project's config can do more than list tools. It can set variables, load other
files, and run commands on its own when you enter the folder. So mise has you trust
a project first.

Until you do, the page says **mise hasn't trusted this folder yet**. powermise
reads the config files as text, without running anything in them, and lists what's
inside each one:

![A folder mise hasn't trusted yet, with its hooks and loaded files highlighted](../../assets/app-tour/project-trust.png)

| Label | What it means |
| --- | --- |
| **Runs on …** | A hook: a command that runs by itself, such as when you enter the folder. Highlighted. |
| **Loads** | A file or script the config loads variables from, or a folder it adds to your `PATH`. Highlighted. |
| **Tools** | The tools it asks for, and their versions. |
| **Sets** | The names of the variables it sets. |
| **Task …** | A task, and the command it runs. |

**Trust Folder…** shows `mise trust` and asks you to confirm. powermise never
trusts a folder for you. Trust only what you would run yourself.

Your terminal can be quicker to trust. mise trusts a folder on its own when you run
`mise install` or `mise run` in it, and newer versions do so for any mise command
you type there. If you want to look first, open the folder in powermise before you
use mise in it. [mise's security page](https://mise.jdx.dev/security.html#configuration-trust)
has the rules.

Trust belongs to the folder, not to what the file says today. If someone changes the
config later, say in an update you pull, mise doesn't ask again.

To take it back, click **Untrust…** at the top of the page (`mise untrust`). It
isn't shown when the folder is trusted only because a folder above it is; revoke
that one in **Health › Trusted folders**.

## At the top of the page

| Button | What it does | Command |
| --- | --- | --- |
| **Show** | Opens the folder in Finder or your file manager | |
| **Terminal** | Opens your terminal app there, with the project's tools and variables ready | `mise en` |
| **Untrust…** | Stops mise from using this folder's config | `mise untrust` |
| **Install Missing** | Installs every tool the project asks for that you don't have. Shown only when something is missing. | `mise install` |

Commands run inside the project's folder, so they affect that project and not your
other ones. The few that change more, like [version files](#version-files-from-other-tools),
say so.

## Tools

**This project** lists the tools the folder asks for: the file that asks, the
version it wants, and whether it's installed. **From your global config** lists the
tools you use everywhere, which also work here.

**Add Tool** adds one to this project's config and installs it, without changing
your other projects. The version can be exact (`22.11.0`), a prefix (`22`), or
`latest`:

```sh
mise use node@22
```

mise writes this to the project's `mise.toml`. If the folder has no config but one
above it does, mise uses that one instead.

Newer versions of a project's tools show up in [Updates](/app-tour/#updates), in a
group for each project you've trusted.

### Version files from other tools

A project may say which version it wants in another tool's file, like `.nvmrc`,
`.python-version`, `.ruby-version`, `rust-toolchain.toml`, `global.json`, or
`package.json`. mise ignores these until you allow them. When powermise
finds one that mise isn't reading, it says so above the tabs.

**Use .nvmrc** tells mise to read that tool's version files:

```sh
mise settings add idiomatic_version_file_enable_tools node
```

This applies to every project, not only this one. You can change it later in
**Settings**, under **Projects**.

## Tasks

Every task the project defines, with its description and the file it's in. Tasks
marked as hidden aren't listed.

**Run** opens a form made from the task's own arguments: a box for each value, a
menu where there are set choices, and a checkbox for each on-or-off flag. The exact command
updates as you fill it in:

```sh
mise run deploy -- staging --dry-run
```

![The Run form for a deploy task, with a menu, a checkbox, and the command it will run](../../assets/app-tour/project-task.png)

The output appears as the task runs, and **Stop** ends it.

Once a task has run, powermise shows when it last ran, how it went, and how long it
usually takes, including runs from your terminal (mise 2026.11.7+). If the config
gives tasks `tags`, buttons above the list show just the ones with that tag (mise
2026.11.2+).

- **Watch** runs a task again each time its files change, until you stop it
  (`mise watch <task>`). It's there for tasks that list their `sources`. It needs
  a tool called watchexec; powermise offers to install it first.
- **Run in Terminal** replaces **Run** for tasks marked `interactive`, which need a
  real terminal to ask you things.
- **What runs first** shows the tasks that run before others.

## Environment

The variables mise sets in this folder, and the file each comes from. Values that
look secret are hidden until you click the eye: ones mise marks `redact = true`,
and names containing words like `TOKEN`, `PASSWORD`, or `API_KEY`.

To add one, fill in **Add a variable** and choose where it goes:

- **mise.toml** is shared with everyone who uses the project.
- **mise.local.toml** is for this computer only. powermise picks it for you when
  the name looks secret. Make sure it's in the project's `.gitignore`: powermise
  doesn't add it.

```sh
mise set --file mise.local.toml API_TOKEN=•••
```

The value never appears in the command shown or in History, but it is saved as
plain text in the file you chose. The trash button removes a variable from the
project file that sets it (`mise unset`).

**Vars** are values the config uses in its own templates and tasks (`[vars]`). If
the config asks you for one, set it with the pencil and mise keeps it on this
computer (`mise vars NAME=VALUE`). **Forget** goes back to the default. This needs
mise 2026.10.6 or newer.

**Secrets** appears only when mise reports a secrets source for the project, which
is an experimental part of mise. It lists names, never values.

### Staging, production, and other environments

If the project has files like `mise.staging.toml`, an **Environment** menu appears
beside the tabs. Pick one to see the tools, variables, and tasks mise would load
with `MISE_ENV=staging`. It's only a preview: anything you change still goes in the
default config files.

## Config files

The files mise reads for this folder, most specific first. When two ask for the
same tool, the higher one wins.

- **Edit a Value…** sets one value in a project file, by its dotted name
  (`mise config set --file mise.toml tools.node 22`).
- **Format Config Files…** tidies their layout without changing any setting
  (`mise fmt`).
- **Lockfile** records the exact versions and checksums, so everyone on the project
  installs the same thing. powermise says whether it's up to date, and **Create
  Lockfile** or **Update** runs `mise lock`.

### Add to this project

mise can write a few common files for you. **Preview…** shows the whole file before
anything is saved (`mise generate … --write`).

- **GitHub Actions workflow** (in `.github/workflows/`) runs a task on GitHub, with
  the project's tools installed by mise.
- **Git pre-commit hook** (`.git/hooks/pre-commit`) runs a task before each commit.
- **Dev container** (`.devcontainer/devcontainer.json`) is a container with mise in
  it, for Codespaces and editors that support them.

The first two need the folder to be a Git repository, and ask which task to run. If the
project already has the file, mise replaces it; an existing pre-commit hook is kept
as `pre-commit.old`.

## Your projects elsewhere in the app

- **Home** says when a trusted project is missing tools it asks for.
- **My Tools › Updates** lists newer versions for each trusted project.
- **Settings**, under **Projects**, has the version files mise reads, folders to
  always trust, tools to ignore, and what your terminal says when you enter a
  project.
- **Health › Trusted folders** lists everything mise trusts, with **Revoke**.

If something isn't working, see
[Troubleshooting](/troubleshooting/#a-project-page-is-empty-or-shows-an-error).
