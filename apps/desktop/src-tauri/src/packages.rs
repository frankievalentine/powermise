//! Newer versions of Homebrew packages, apps, and fonts: from Homebrew for
//! what it installed, and from mise for what mise installed.
use std::{
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

use powermise_mise::{
    PackageKind, PackageOwner, PackageRef, PackageUpdate, PackageUpgrade, add_cask_details,
    declared_packages, package_upgrades, parse_brew_outdated,
};
use serde::Serialize;

use crate::{CommandResult, find_program, home_dir, message, mise_commands::client};

pub(crate) fn brew() -> CommandResult<PathBuf> {
    find_program("brew").ok_or_else(|| "Homebrew isn't installed on this computer".into())
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageReport {
    updates: Vec<PackageUpdate>,
    /// What couldn't be checked, and why. The rest is still listed.
    errors: Vec<String>,
}

/// Runs a Homebrew command that only reads, for its JSON.
fn brew_json(brew: &Path, arguments: &[&str], refresh: bool) -> CommandResult<serde_json::Value> {
    let mut command = Command::new(brew);
    command
        .args(arguments)
        .current_dir(home_dir().unwrap_or_else(std::env::temp_dir))
        .stdin(Stdio::null())
        .env("NO_COLOR", "1")
        .env("HOMEBREW_NO_ENV_HINTS", "1");
    // Homebrew refreshes its list of versions first when it's old.
    if !refresh {
        command.env("HOMEBREW_NO_AUTO_UPDATE", "1");
    }
    let output = command.output().map_err(message)?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(stderr
            .lines()
            .find(|line| line.starts_with("Error:"))
            .unwrap_or(stderr.trim())
            .to_owned());
    }
    serde_json::from_slice(&output.stdout).map_err(message)
}

fn homebrew_updates(brew: &Path) -> CommandResult<Vec<PackageUpdate>> {
    let mut updates = parse_brew_outdated(&brew_json(brew, &["outdated", "--json=v2"], true)?);
    let casks: Vec<String> = updates
        .iter()
        .filter(|update| update.package.kind == PackageKind::Cask)
        .map(|update| update.package.name.clone())
        .collect();
    if !casks.is_empty() {
        let arguments: Vec<&str> = ["info", "--json=v2", "--cask"]
            .into_iter()
            .chain(casks.iter().map(String::as_str))
            .collect();
        // Only names and the password hint; the updates stand without them.
        if let Ok(details) = brew_json(brew, &arguments, false) {
            add_cask_details(&mut updates, &details);
        }
    }
    Ok(updates)
}

fn mise_updates(homebrew: bool) -> CommandResult<Vec<PackageUpdate>> {
    let client = client()?;
    let status = client.bootstrap_status().map_err(message)?;
    client
        .package_updates(&declared_packages(&status, homebrew))
        .map_err(message)
}

/// Homebrew packages, apps, and fonts with a newer version (macOS and Linux).
#[tauri::command]
pub async fn package_updates() -> CommandResult<PackageReport> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut report = PackageReport::default();
        if cfg!(windows) {
            return report;
        }
        let brew = brew().ok();
        // Independent, and each can take a few seconds.
        let (homebrew, mise) = std::thread::scope(|scope| {
            let homebrew = scope.spawn(|| brew.as_deref().map(homebrew_updates));
            let mise = crate::find_mise().map(|_| mise_updates(brew.is_some()));
            (homebrew.join().ok().flatten(), mise)
        });
        for (name, result) in [("Homebrew", homebrew), ("mise", mise)] {
            match result {
                Some(Ok(updates)) => report.updates.extend(updates),
                Some(Err(error)) => report.errors.push(format!("{name}: {error}")),
                None => {}
            }
        }
        report
    })
    .await
    .map_err(message)
}

/// Opens the terminal app upgrading one package, for installers that ask for
/// an administrator password.
#[tauri::command]
pub fn upgrade_package_in_terminal(package: PackageRef) -> CommandResult<()> {
    let home = home_dir().ok_or("could not determine your home directory")?;
    let owner = package.owner;
    let command = package_upgrades(&[package])
        .map_err(message)?
        .into_iter()
        .next()
        .ok_or("nothing to upgrade")?;
    let program = match owner {
        PackageOwner::Homebrew => brew()?,
        PackageOwner::Mise => crate::find_mise().ok_or("mise is not installed")?,
    };
    let arguments = match &command {
        PackageUpgrade::Homebrew(arguments) => arguments,
        PackageUpgrade::Mise(command) => command.arguments(),
    };
    crate::terminal::open(&home, &program, arguments).map_err(message)
}

#[cfg(test)]
mod tests {
    /// Prints this computer's real report; changes nothing.
    #[test]
    #[ignore = "asks the real Homebrew and mise"]
    fn prints_the_real_report() {
        let report = tauri::async_runtime::block_on(super::package_updates()).unwrap();
        println!("{}", serde_json::to_string_pretty(&report).unwrap());
    }
}
