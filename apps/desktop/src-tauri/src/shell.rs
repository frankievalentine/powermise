//! Turning mise on in the person's shell: which startup file that is on this
//! computer, whether it already does it, and adding the line
//! (<https://mise.jdx.dev/shell-setup.html>).
//!
//! `mise doctor` can only tell from inside a shell. An app opened from
//! Finder, the Start menu, or a launcher isn't in one, so to it mise always
//! looks turned off; this reads the startup files instead, and asks the shell
//! itself when they don't settle it.
use std::{
    fs::{self, OpenOptions},
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    time::Duration,
};

use serde::Serialize;
use tauri::State;

use crate::{CommandResult, find_mise, find_program, home_dir, message, mise_commands::MiseState};

#[derive(Clone, Copy, Debug, PartialEq)]
enum Shell {
    Zsh,
    Bash,
    Fish,
    Pwsh,
}

impl Shell {
    fn title(self) -> &'static str {
        match self {
            Self::Zsh => "zsh",
            Self::Bash => "bash",
            Self::Fish => "fish",
            Self::Pwsh => "PowerShell",
        }
    }

    /// The line mise's docs give for this shell, naming mise as `mise`.
    fn line(self, mise: &str) -> String {
        match self {
            Self::Zsh => format!("eval \"$({mise} activate zsh)\""),
            Self::Bash => format!("eval \"$({mise} activate bash)\""),
            Self::Fish => format!("{mise} activate fish | source"),
            Self::Pwsh => {
                format!("(&{mise} activate pwsh) | Out-String | Invoke-Expression")
            }
        }
    }
}

/// A line to add at the end of a startup file.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Addition {
    file: PathBuf,
    line: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellSetup {
    /// `zsh`, `PowerShell`, …, or the program's name when powermise has no
    /// steps for it.
    shell: String,
    on: bool,
    /// What turning it on adds, and where. Empty when it's already on, or
    /// when powermise doesn't know the shell well enough to edit its files.
    additions: Vec<Addition>,
}

/// The login shell. Windows apps have no `SHELL`; PowerShell is what Windows
/// Terminal opens.
fn login_shell() -> (Option<Shell>, PathBuf) {
    if cfg!(windows) {
        return (Some(Shell::Pwsh), PathBuf::from("powershell"));
    }
    let path = std::env::var_os("SHELL")
        .filter(|shell| !shell.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(if cfg!(target_os = "macos") {
                "/bin/zsh"
            } else {
                "/bin/bash"
            })
        });
    let shell = match path.file_name().and_then(|name| name.to_str()) {
        Some("zsh") => Some(Shell::Zsh),
        Some("bash") => Some(Shell::Bash),
        Some("fish") => Some(Shell::Fish),
        Some("pwsh") => Some(Shell::Pwsh),
        _ => None,
    };
    (shell, path)
}

/// How a startup file should name mise: by name when a package manager put it
/// on `PATH`, or by its path when it's in the home folder (`~/.local/bin`
/// isn't on every shell's `PATH`).
fn mise_reference(mise: &Path, home: &Path) -> String {
    let relative = mise
        .strip_prefix(home)
        .ok()
        .and_then(Path::to_str)
        .filter(|path| {
            !cfg!(windows)
                && path
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c))
        });
    relative.map_or_else(|| "mise".into(), |path| format!("~/{path}"))
}

/// Runs a shell without its interactive startup files and returns the lines
/// it prints.
fn ask(program: &Path, arguments: &[&str]) -> Vec<String> {
    let mut command = Command::new(program);
    command.args(arguments).stdin(Stdio::null());
    hide_window(&mut command);
    command
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .map(|line| line.trim().to_owned())
                .filter(|line| !line.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(windows)]
fn hide_window(command: &mut Command) {
    // CREATE_NO_WINDOW: no console flashes up.
    std::os::windows::process::CommandExt::creation_flags(command, 0x0800_0000);
}

#[cfg(not(windows))]
fn hide_window(_: &mut Command) {}

/// Where zsh reads `.zshrc`. `ZDOTDIR` is often set in `~/.zshenv`, which an
/// app never sees, so zsh is asked.
fn zsh_dir(zsh: &Path, home: &Path) -> PathBuf {
    ask(zsh, &["-c", "print -r -- \"${ZDOTDIR:-$HOME}\""])
        .pop()
        .map(PathBuf::from)
        .filter(|dir| dir.is_absolute())
        .unwrap_or_else(|| home.to_path_buf())
}

fn fish_dir(fish: &Path, home: &Path) -> PathBuf {
    ask(fish, &["-c", "echo $__fish_config_dir"])
        .pop()
        .map(PathBuf::from)
        .filter(|dir| dir.is_absolute())
        .unwrap_or_else(|| home.join(".config/fish"))
}

/// Each installed PowerShell's profiles, the one for every host first. Asked
/// for, because `Documents` moves (OneDrive, folder redirection).
fn powershell_profiles() -> Vec<Vec<PathBuf>> {
    ["powershell", "pwsh"]
        .iter()
        .filter_map(|name| find_program(name))
        .map(|program| {
            ask(
                &program,
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $PROFILE.CurrentUserAllHosts; $PROFILE.CurrentUserCurrentHost",
                ],
            )
            .into_iter()
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .collect::<Vec<_>>()
        })
        .filter(|profiles| !profiles.is_empty())
        .collect()
}

/// A startup file's text. PowerShell 5.1 writes UTF-16 by default.
fn read(file: &Path) -> io::Result<String> {
    let bytes = fs::read(file)?;
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let units: Vec<u16> = rest
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .collect();
        return Ok(String::from_utf16_lossy(&units));
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "it uses a text encoding powermise doesn't write",
        ));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// The lines of a file that aren't comments; none when it can't be read.
fn active_lines(file: &Path) -> Vec<String> {
    read(file)
        .unwrap_or_default()
        .lines()
        .map(|line| line.trim().to_owned())
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .collect()
}

/// Whether a file turns mise on, however its path is written or quoted.
/// `--shims` only puts stand-in commands on `PATH`, so it doesn't count.
fn turns_on(file: &Path) -> bool {
    active_lines(file).iter().any(|line| {
        let plain = line.replace(['"', '\''], "").replace("mise.exe", "mise");
        plain.contains("mise activate") && !plain.contains("--shims")
    })
}

/// The login file bash reads on macOS, where Terminal opens login shells: the
/// first that exists. A new `.bash_profile` would hide a `.profile`.
fn bash_login_file(home: &Path) -> PathBuf {
    [".bash_profile", ".bash_login", ".profile"]
        .iter()
        .map(|name| home.join(name))
        .find(|path| path.is_file())
        .unwrap_or_else(|| home.join(".bash_profile"))
}

const SOURCE_BASHRC: &str = "[ -f ~/.bashrc ] && . ~/.bashrc";

/// What bash still needs. `login` when new windows are login shells.
fn bash_additions(home: &Path, login: bool, line: &str) -> Vec<Addition> {
    let bashrc = home.join(".bashrc");
    let login_file = bash_login_file(home);
    if login && turns_on(&login_file) {
        return Vec::new();
    }
    let mut additions = Vec::new();
    if !turns_on(&bashrc) {
        additions.push(Addition {
            file: bashrc,
            line: line.into(),
        });
    }
    if login
        && !active_lines(&login_file)
            .iter()
            .any(|line| line.contains(".bashrc"))
    {
        additions.push(Addition {
            file: login_file,
            line: SOURCE_BASHRC.into(),
        });
    }
    additions
}

/// The lines still to add for `shell`; none means its files turn mise on.
fn additions(shell: Shell, program: &Path, home: &Path, mise: &str) -> Vec<Addition> {
    let line = shell.line(mise);
    let add = |file: PathBuf| Addition {
        file,
        line: line.clone(),
    };
    match shell {
        Shell::Zsh => {
            let dir = zsh_dir(program, home);
            let on = [".zshrc", ".zprofile", ".zshenv", ".zlogin"]
                .iter()
                .any(|name| turns_on(&dir.join(name)));
            if on {
                Vec::new()
            } else {
                vec![add(dir.join(".zshrc"))]
            }
        }
        Shell::Bash => bash_additions(home, cfg!(target_os = "macos"), &line),
        Shell::Fish => {
            let dir = fish_dir(program, home);
            let extra = fs::read_dir(dir.join("conf.d"))
                .into_iter()
                .flatten()
                .flatten()
                .map(|entry| entry.path());
            let config = dir.join("config.fish");
            if std::iter::once(config.clone())
                .chain(extra)
                .any(|file| turns_on(&file))
            {
                Vec::new()
            } else {
                vec![add(config)]
            }
        }
        // Windows PowerShell and PowerShell 7 each have their own profile.
        Shell::Pwsh => powershell_profiles()
            .into_iter()
            .filter(|profiles| !profiles.iter().any(|file| turns_on(file)))
            .filter_map(|profiles| profiles.into_iter().next())
            .map(add)
            .collect(),
    }
}

/// Opens the shell as a terminal would and asks whether mise is on, for
/// setups the files don't show (a plugin, a file they load, Homebrew's fish).
/// Gives up after a few seconds: a startup file can wait for something.
fn shell_says_on(program: &Path) -> bool {
    const MARK: &str = "__powermise__";
    let script = format!("echo {MARK}\"$MISE_SHELL\"{MARK}");
    let mut command = Command::new(program);
    command
        .args(if cfg!(target_os = "macos") {
            &["-l", "-i", "-c"][..]
        } else {
            &["-i", "-c"][..]
        })
        .arg(&script)
        // Set when powermise itself was started from a shell.
        .env_remove("MISE_SHELL")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    let Ok(mut child) = command.spawn() else {
        return false;
    };
    let (sender, receiver) = mpsc::channel();
    if let Some(output) = child.stdout.take() {
        std::thread::spawn(move || {
            // Reads up to the answer, not to the end: something a startup
            // file left running can keep the pipe open.
            for line in BufReader::new(output).split(b'\n').map_while(Result::ok) {
                let line = String::from_utf8_lossy(&line).into_owned();
                if let Some(answer) = line.split(MARK).nth(1) {
                    let _ = sender.send(!answer.is_empty());
                    return;
                }
            }
        });
    }
    let on = receiver
        .recv_timeout(Duration::from_secs(5))
        .unwrap_or(false);
    let _ = child.kill();
    let _ = child.wait();
    on
}

fn setup() -> CommandResult<ShellSetup> {
    let home = home_dir().ok_or("could not determine your home directory")?;
    let mise = find_mise().map_or_else(|| "mise".into(), |mise| mise_reference(&mise, &home));
    let (shell, program) = login_shell();
    let Some(shell) = shell else {
        let name = program
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        // Nushell and others: no answer beats a wrong one.
        return Ok(ShellSetup {
            shell: name,
            on: false,
            additions: Vec::new(),
        });
    };
    let mut additions = additions(shell, &program, &home, &mise);
    // No PowerShell answered: there's nothing to say it's on, either.
    let unknown = shell == Shell::Pwsh && additions.is_empty() && powershell_profiles().is_empty();
    let on = !unknown
        && (additions.is_empty()
            || (shell != Shell::Pwsh && find_mise().is_some() && shell_says_on(&program)));
    if on {
        additions.clear();
    }
    Ok(ShellSetup {
        shell: shell.title().into(),
        on,
        additions,
    })
}

/// Whether new terminal windows have mise turned on.
pub fn is_on() -> bool {
    setup().is_ok_and(|setup| setup.on)
}

/// Adds `line` at the end of `file`, creating both the file and its folder if
/// needed. Never rewrites what's there, and never adds the line twice.
fn append(file: &Path, line: &str) -> io::Result<()> {
    let text = match read(file) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(error),
    };
    if text.lines().any(|existing| existing.trim() == line) {
        return Ok(());
    }
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder)?;
    }
    let ending = if text.contains("\r\n") { "\r\n" } else { "\n" };
    // The file may not end with a line break; the line must not join the last.
    let gap = if text.is_empty() || text.ends_with('\n') {
        ""
    } else {
        ending
    };
    let added = format!("{gap}{line}{ending}");
    let utf16 = fs::read(file).is_ok_and(|bytes| bytes.starts_with(&[0xFF, 0xFE]));
    let bytes = if utf16 {
        added.encode_utf16().flat_map(u16::to_le_bytes).collect()
    } else {
        added.into_bytes()
    };
    // Appending follows symlinks, so dotfiles kept in a repository stay linked.
    OpenOptions::new()
        .append(true)
        .create(true)
        .open(file)?
        .write_all(&bytes)
}

#[tauri::command]
pub async fn shell_setup() -> CommandResult<ShellSetup> {
    tauri::async_runtime::spawn_blocking(setup)
        .await
        .map_err(message)?
}

/// Adds the lines [`shell_setup`] shows, worked out again here so the window
/// never names a file or a line itself. Kept in History like a command.
#[tauri::command]
pub async fn turn_on_shell(state: State<'_, MiseState>) -> CommandResult<ShellSetup> {
    let (added, result) = tauri::async_runtime::spawn_blocking(|| {
        let mut added = Vec::new();
        let result = setup().and_then(|setup| {
            if setup.additions.is_empty() && !setup.on {
                return Err(format!("powermise doesn't have steps for {}", setup.shell));
            }
            for Addition { file, line } in &setup.additions {
                append(file, line).map_err(|error| match error.kind() {
                    io::ErrorKind::PermissionDenied => {
                        format!("permission denied: {}", file.display())
                    }
                    _ => format!("{}: {error}", file.display()),
                })?;
                added.push(format!("# Added to {}: {line}", file.display()));
            }
            Ok(ShellSetup {
                on: true,
                additions: Vec::new(),
                ..setup
            })
        });
        (added, result)
    })
    .await
    .map_err(message)?;
    for entry in added {
        state.record(entry);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("powermise-shell-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    const LINE: &str = "eval \"$(~/.local/bin/mise activate zsh)\"";

    #[test]
    fn the_line_never_joins_the_last_one_or_repeats() {
        let file = folder("append").join("nested/.zshrc");
        append(&file, LINE).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), format!("{LINE}\n"));

        fs::write(&file, "alias gs=\"git status\"").unwrap();
        append(&file, LINE).unwrap();
        append(&file, LINE).unwrap();
        assert_eq!(
            fs::read_to_string(&file).unwrap(),
            format!("alias gs=\"git status\"\n{LINE}\n")
        );
    }

    #[test]
    fn windows_files_keep_their_line_endings_and_encoding() {
        let file = folder("windows").join("profile.ps1");
        fs::write(&file, "Set-Alias g git\r\n").unwrap();
        append(&file, "x").unwrap();
        assert_eq!(
            fs::read_to_string(&file).unwrap(),
            "Set-Alias g git\r\nx\r\n"
        );

        let utf16 = |text: &str| {
            let mut bytes = vec![0xFF, 0xFE];
            bytes.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
            bytes
        };
        fs::write(&file, utf16("Set-Alias g git\r\n")).unwrap();
        append(&file, "x").unwrap();
        assert_eq!(fs::read(&file).unwrap(), utf16("Set-Alias g git\r\nx\r\n"));
    }

    #[test]
    fn a_line_that_turns_mise_on_counts_however_its_written() {
        let file = folder("detect").join("rc");
        for (text, on) in [
            (LINE, true),
            ("eval \"$(\"$HOME/.local/bin/mise\" activate zsh)\"", true),
            (
                "  (&mise activate pwsh) | Out-String | Invoke-Expression",
                true,
            ),
            ("# eval \"$(mise activate zsh)\"", false),
            ("eval \"$(mise activate zsh --shims)\"", false),
            ("export EDITOR=mise", false),
        ] {
            fs::write(&file, text).unwrap();
            assert_eq!(turns_on(&file), on, "{text}");
        }
    }

    #[test]
    fn bash_on_macos_also_needs_a_login_file_that_loads_bashrc() {
        let home = folder("bash");
        let line = "eval \"$(mise activate bash)\"";
        let files = |login| {
            bash_additions(&home, login, line)
                .into_iter()
                .map(|addition| {
                    addition
                        .file
                        .file_name()
                        .unwrap()
                        .to_str()
                        .unwrap()
                        .to_owned()
                })
                .collect::<Vec<_>>()
        };
        assert_eq!(files(false), [".bashrc"]);
        assert_eq!(files(true), [".bashrc", ".bash_profile"]);
        // An existing .profile is used: a new .bash_profile would hide it.
        fs::write(home.join(".profile"), "export A=1\n").unwrap();
        assert_eq!(files(true), [".bashrc", ".profile"]);
        fs::write(home.join(".profile"), ". \"$HOME/.bashrc\"\n").unwrap();
        fs::write(home.join(".bashrc"), line).unwrap();
        assert!(files(true).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn mise_in_the_home_folder_is_named_by_path() {
        let home = Path::new("/Users/me");
        let name = |path: &str| mise_reference(Path::new(path), home);
        assert_eq!(name("/Users/me/.local/bin/mise"), "~/.local/bin/mise");
        assert_eq!(name("/opt/homebrew/bin/mise"), "mise");
    }

    /// The whole way with a real zsh: a `ZDOTDIR` only `.zshenv` knows, and
    /// mise turned on by a file `.zshrc` loads.
    #[cfg(unix)]
    #[test]
    fn a_real_zsh_answers() {
        let zsh = Path::new("/bin/zsh");
        if !zsh.is_file() {
            return;
        }
        let home = folder("zsh");
        let dir = home.join("dots");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            home.join(".zshenv"),
            format!("export ZDOTDIR={}\n", dir.display()),
        )
        .unwrap();
        let wrapper = home.join("zsh");
        fs::write(
            &wrapper,
            format!(
                "#!/bin/sh\nHOME='{}' exec env -u ZDOTDIR /bin/zsh \"$@\"\n",
                home.display()
            ),
        )
        .unwrap();
        let mut permissions = fs::metadata(&wrapper).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut permissions, 0o755);
        fs::set_permissions(&wrapper, permissions).unwrap();

        assert_eq!(zsh_dir(&wrapper, &home), dir);
        assert_eq!(additions(Shell::Zsh, &wrapper, &home, "mise").len(), 1);
        assert!(!shell_says_on(&wrapper));
        fs::write(dir.join("extra.zsh"), "export MISE_SHELL=zsh\n").unwrap();
        fs::write(dir.join(".zshrc"), "source $ZDOTDIR/extra.zsh\n").unwrap();
        assert!(shell_says_on(&wrapper));
    }

    /// Adds the line for real in an empty home, then asks zsh and mise.
    #[cfg(unix)]
    #[test]
    fn a_real_mise_turns_on() {
        let (zsh, Some(mise)) = (Path::new("/bin/zsh"), find_mise()) else {
            return;
        };
        if !zsh.is_file() {
            return;
        }
        let home = folder("mise");
        fs::create_dir_all(home.join(".local/bin")).unwrap();
        std::os::unix::fs::symlink(&mise, home.join(".local/bin/mise")).unwrap();
        fs::write(home.join(".zshrc"), "alias gs='git status'").unwrap();
        let wrapper = home.join("zsh");
        fs::write(
            &wrapper,
            format!(
                "#!/bin/sh\nexec env -i HOME='{}' PATH=/usr/bin:/bin TERM=dumb /bin/zsh \"$@\"\n",
                home.display()
            ),
        )
        .unwrap();
        let mut permissions = fs::metadata(&wrapper).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut permissions, 0o755);
        fs::set_permissions(&wrapper, permissions).unwrap();

        let name = mise_reference(&home.join(".local/bin/mise"), &home);
        assert!(!shell_says_on(&wrapper));
        for Addition { file, line } in additions(Shell::Zsh, &wrapper, &home, &name) {
            append(&file, &line).unwrap();
        }
        assert!(additions(Shell::Zsh, &wrapper, &home, &name).is_empty());
        assert!(shell_says_on(&wrapper));
    }
}
