//! Opening the person's terminal app in a folder, running one mise command.
use std::{io, path::Path, process::Command};

/// Single-quotes `text` for a POSIX shell.
fn shell_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// A one-time script that runs `line`, then leaves an ordinary shell open. It
/// deletes itself first, and only this account can read it.
fn command_file(line: &str) -> io::Result<std::path::PathBuf> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or_default();
    let path =
        std::env::temp_dir().join(format!("powermise-{}-{stamp}.command", std::process::id()));
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o700);
    let script =
        format!("#!/bin/sh\nrm -f -- \"$0\"\nclear\n{line}\nexec \"${{SHELL:-/bin/zsh}}\" -l\n");
    io::Write::write_all(&mut options.open(&path)?, script.as_bytes())?;
    Ok(path)
}

/// Opens a terminal window in `directory` that runs `mise <arguments>` and
/// stays open afterwards.
pub fn open(directory: &Path, mise: &Path, arguments: &[String]) -> io::Result<()> {
    let command_line = std::iter::once(shell_quote(&mise.to_string_lossy()))
        .chain(arguments.iter().map(|argument| shell_quote(argument)))
        .collect::<Vec<_>>()
        .join(" ");
    let directory_text = directory.to_string_lossy();

    if cfg!(target_os = "macos") {
        // A `.command` file opens in the person's terminal like any document.
        // Scripting Terminal instead would need macOS's Automation permission.
        let file = command_file(&format!(
            "cd {} && {command_line}",
            shell_quote(&directory_text)
        ))?;
        return Command::new("/usr/bin/open").arg(&file).spawn().map(|_| ());
    }

    if cfg!(windows) {
        // A new PowerShell window in the folder; `start` needs an empty title.
        let invocation = std::iter::once(format!(
            "& '{}'",
            mise.to_string_lossy().replace('\'', "''")
        ))
        .chain(
            arguments
                .iter()
                .map(|argument| format!("'{}'", argument.replace('\'', "''"))),
        )
        .collect::<Vec<_>>()
        .join(" ");
        return Command::new("cmd")
            .args([
                "/C",
                "start",
                "",
                "/D",
                &directory_text,
                "powershell",
                "-NoExit",
                "-Command",
                &invocation,
            ])
            .spawn()
            .map(|_| ());
    }

    // Linux: the first terminal that's installed. The shell stays open after
    // mise exits so the output can be read.
    let keep_open = format!("{command_line}; exec \"${{SHELL:-sh}}\"");
    let candidates: [(&str, Vec<String>); 5] = [
        (
            "x-terminal-emulator",
            vec!["-e".into(), "sh".into(), "-c".into(), keep_open.clone()],
        ),
        (
            "gnome-terminal",
            vec!["--".into(), "sh".into(), "-c".into(), keep_open.clone()],
        ),
        (
            "konsole",
            vec!["-e".into(), "sh".into(), "-c".into(), keep_open.clone()],
        ),
        (
            "xfce4-terminal",
            vec!["-x".into(), "sh".into(), "-c".into(), keep_open.clone()],
        ),
        (
            "xterm",
            vec!["-e".into(), "sh".into(), "-c".into(), keep_open.clone()],
        ),
    ];
    for (program, program_arguments) in candidates {
        if let Some(found) = crate::find_program(program) {
            return Command::new(found)
                .args(&program_arguments)
                .current_dir(directory)
                .spawn()
                .map(|_| ());
        }
    }
    Err(io::Error::new(
        io::ErrorKind::NotFound,
        "no terminal app was found (tried x-terminal-emulator, gnome-terminal, konsole, xfce4-terminal, xterm)",
    ))
}

#[cfg(test)]
mod tests {
    use super::{command_file, shell_quote};

    #[cfg(unix)]
    #[test]
    fn the_script_runs_its_line_and_removes_itself() {
        let folder = std::env::temp_dir().join(format!("powermise it's {}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let line = format!("cd {} && pwd > ran", shell_quote(&folder.to_string_lossy()));
        let script = command_file(&line).unwrap();
        std::process::Command::new(&script)
            .env("SHELL", "/usr/bin/true")
            .env("TERM", "dumb")
            .status()
            .unwrap();
        assert!(folder.join("ran").is_file());
        assert!(!script.exists());
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn quotes_survive_single_quotes() {
        assert_eq!(shell_quote("it's"), "'it'\\''s'");
        assert_eq!(shell_quote("/a b/c"), "'/a b/c'");
    }
}
