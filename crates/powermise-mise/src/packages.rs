//! Newer versions of Homebrew packages, apps, and fonts, and the commands
//! that upgrade them.
//!
//! Whoever installed a package has to upgrade it. mise leaves a cask that
//! Homebrew installed alone, and Homebrew doesn't see one that mise installed
//! (https://mise.jdx.dev/bootstrap/packages/brew-cask.html), so both are asked.
use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{BootstrapStatus, MiseAdapterError, MiseCommand, validate_import_package};

/// Who installed a package, and so who upgrades it.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PackageOwner {
    Homebrew,
    Mise,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PackageKind {
    Formula,
    /// An app, a font, or a command-line tool shipped as a cask.
    Cask,
}

/// A package to upgrade, as the window names it.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageRef {
    pub owner: PackageOwner,
    pub kind: PackageKind,
    /// Tap-qualified for other taps (`mongodb/brew/mongodb-community`).
    pub name: String,
}

impl PackageRef {
    /// `brew:jq`, or `brew-cask:ghostty`.
    pub fn spec(&self) -> String {
        let manager = match self.kind {
            PackageKind::Formula => "brew",
            PackageKind::Cask => "brew-cask",
        };
        format!("{manager}:{}", self.name)
    }

    fn short_name(&self) -> &str {
        short_name(&self.name)
    }
}

fn short_name(name: &str) -> &str {
    name.rsplit('/').next().unwrap_or(name)
}

/// An installed package with a newer version.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageUpdate {
    #[serde(flatten)]
    pub package: PackageRef,
    /// The app's own name (`Visual Studio Code`), when it's known.
    pub title: Option<String>,
    pub current: Option<String>,
    pub latest: String,
    /// Held back with `brew pin`.
    pub pinned: bool,
    /// Its installer asks for an administrator password, so it has to run in
    /// a terminal.
    pub needs_terminal: bool,
}

/// `brew outdated --json=v2`.
pub fn parse_brew_outdated(json: &Value) -> Vec<PackageUpdate> {
    let list = |key: &str, kind: PackageKind| {
        json.get(key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(move |entry| {
                Some(PackageUpdate {
                    package: PackageRef {
                        owner: PackageOwner::Homebrew,
                        kind,
                        name: entry.get("name")?.as_str()?.to_owned(),
                    },
                    title: None,
                    current: entry
                        .get("installed_versions")
                        .and_then(Value::as_array)
                        .and_then(|versions| versions.last()?.as_str())
                        .map(str::to_owned),
                    latest: entry.get("current_version")?.as_str()?.to_owned(),
                    pinned: entry.get("pinned").and_then(Value::as_bool) == Some(true),
                    needs_terminal: false,
                })
            })
    };
    list("formulae", PackageKind::Formula)
        .chain(list("casks", PackageKind::Cask))
        .collect()
}

/// Adds app names, and which apps need a password, from
/// `brew info --json=v2 --cask <name>…`.
pub fn add_cask_details(updates: &mut [PackageUpdate], json: &Value) {
    for cask in json
        .get("casks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(token) = cask.get("token").and_then(Value::as_str) else {
            continue;
        };
        for update in updates.iter_mut().filter(|update| {
            update.package.kind == PackageKind::Cask && update.package.short_name() == token
        }) {
            update.title = cask
                .pointer("/name/0")
                .and_then(Value::as_str)
                .map(str::to_owned);
            update.needs_terminal = cask
                .get("artifacts")
                .and_then(Value::as_array)
                .is_some_and(|artifacts| artifacts.iter().any(asks_for_password));
        }
    }
}

/// Installer packages, and uninstall steps Homebrew runs with `sudo` (an
/// upgrade uninstalls the old version first).
fn asks_for_password(artifact: &Value) -> bool {
    ["pkg", "installer"]
        .iter()
        .any(|key| artifact.get(key).is_some())
        || artifact
            .get("uninstall")
            .and_then(Value::as_array)
            .is_some_and(|steps| {
                steps.iter().any(|step| {
                    ["pkgutil", "launchctl", "kext", "delete", "script"]
                        .iter()
                        .any(|key| step.get(key).is_some())
                })
            })
}

/// The packages to ask mise about: Homebrew ones a config lists that are
/// installed, except formulas when Homebrew is here to report them (it sees
/// the ones mise installed too).
pub fn declared_packages(status: &BootstrapStatus, homebrew: bool) -> Vec<(PackageRef, String)> {
    let managers = [
        ("brew", PackageKind::Formula),
        ("brew-cask", PackageKind::Cask),
    ];
    managers
        .into_iter()
        .filter(|(_, kind)| !(homebrew && *kind == PackageKind::Formula))
        .filter_map(|(manager, kind)| Some((status.packages.get(manager)?, kind)))
        .filter(|(manager, _)| manager.available)
        .flat_map(|(manager, kind)| {
            manager
                .packages
                .iter()
                .filter(|package| !package.installed_version.is_empty())
                .map(move |package| {
                    (
                        PackageRef {
                            owner: PackageOwner::Mise,
                            kind,
                            name: package.package.clone(),
                        },
                        package.installed_version.clone(),
                    )
                })
        })
        .collect()
}

/// What `mise bootstrap packages upgrade --dry-run` would upgrade, out of
/// `declared`. It has no JSON; it prints `pour jq/1.8.1 (requested)`,
/// `build x/1.0 from source (requested, …)`, or `install cask ghostty/1.4.0`
/// with that cask's steps on the lines after it.
pub fn parse_upgrade_plan(text: &str, declared: &[(PackageRef, String)]) -> Vec<PackageUpdate> {
    let mut updates: Vec<PackageUpdate> = Vec::new();
    // Whether the lines being read belong to a cask in `updates`.
    let mut in_cask = false;
    for line in text.lines().map(str::trim) {
        let (kind, rest) = if let Some(rest) = line.strip_prefix("install cask ") {
            (PackageKind::Cask, rest)
        } else if let Some(rest) = line
            .strip_prefix("pour ")
            .or_else(|| line.strip_prefix("build "))
        {
            // Dependencies come along; you didn't ask for them.
            if !line.contains("(requested") {
                continue;
            }
            (PackageKind::Formula, rest)
        } else {
            let asks = line.starts_with("install pkg ")
                || (line.starts_with("run installer ") && line.ends_with(" with sudo"));
            if in_cask
                && asks
                && let Some(update) = updates.last_mut()
            {
                update.needs_terminal = true;
            }
            continue;
        };
        in_cask = false;
        let Some((name, latest)) = rest.split(' ').next().and_then(|item| item.split_once('/'))
        else {
            continue;
        };
        let Some((package, current)) = declared
            .iter()
            .find(|(package, _)| package.kind == kind && package.short_name() == name)
        else {
            continue;
        };
        in_cask = kind == PackageKind::Cask;
        updates.push(PackageUpdate {
            package: package.clone(),
            title: None,
            current: Some(current.clone()),
            latest: latest.to_owned(),
            pinned: false,
            needs_terminal: false,
        });
    }
    updates
}

/// One command that upgrades packages.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PackageUpgrade {
    /// Arguments for `brew`.
    Homebrew(Vec<String>),
    Mise(MiseCommand),
}

/// The commands that upgrade exactly these packages: `brew upgrade` for
/// formulas and for casks, then mise for its own.
pub fn package_upgrades(packages: &[PackageRef]) -> Result<Vec<PackageUpgrade>, MiseAdapterError> {
    for package in packages {
        validate_import_package(&package.spec())?;
    }
    let mut commands = Vec::new();
    for (flag, kind) in [
        ("--formula", PackageKind::Formula),
        ("--cask", PackageKind::Cask),
    ] {
        let names: BTreeSet<_> = packages
            .iter()
            .filter(|package| package.owner == PackageOwner::Homebrew && package.kind == kind)
            .map(|package| package.name.clone())
            .collect();
        if !names.is_empty() {
            commands.push(PackageUpgrade::Homebrew(
                ["upgrade".to_owned(), flag.to_owned()]
                    .into_iter()
                    .chain(names)
                    .collect(),
            ));
        }
    }
    let specs: BTreeSet<_> = packages
        .iter()
        .filter(|package| package.owner == PackageOwner::Mise)
        .map(PackageRef::spec)
        .collect();
    if !specs.is_empty() {
        let specs: Vec<_> = specs.into_iter().collect();
        commands.push(PackageUpgrade::Mise(MiseCommand::packages_upgrade(&specs)?));
    }
    Ok(commands)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn package(owner: PackageOwner, kind: PackageKind, name: &str) -> PackageRef {
        PackageRef {
            owner,
            kind,
            name: name.into(),
        }
    }

    #[test]
    fn reads_what_homebrew_reports() {
        let mut updates = parse_brew_outdated(&json!({
            "formulae": [
                { "name": "biome", "installed_versions": ["2.6.11"], "current_version": "2.6.12", "pinned": false },
                { "name": "mongodb/brew/mongodb-community", "installed_versions": ["8.0.3", "8.0.4"], "current_version": "8.0.5", "pinned": true },
            ],
            "casks": [
                { "name": "codexbar", "installed_versions": ["0.87.0"], "current_version": "0.88.1" },
                { "name": "tailscale-app", "installed_versions": ["1.98.8"], "current_version": "1.106.7" },
            ],
        }));
        add_cask_details(
            &mut updates,
            &json!({ "casks": [
                { "token": "codexbar", "name": ["CodexBar"], "artifacts": [
                    { "uninstall": [{ "quit": "com.steipete.codexbar" }] }, { "app": ["CodexBar.app"] },
                ] },
                { "token": "tailscale-app", "name": ["Tailscale"], "artifacts": [{ "pkg": ["Tailscale.pkg"] }] },
            ] }),
        );
        let seen: Vec<_> = updates
            .iter()
            .map(|update| {
                (
                    update.package.spec(),
                    update.title.as_deref(),
                    update.current.as_deref(),
                    update.latest.as_str(),
                    update.pinned,
                    update.needs_terminal,
                )
            })
            .collect();
        assert_eq!(
            seen,
            [
                (
                    "brew:biome".into(),
                    None,
                    Some("2.6.11"),
                    "2.6.12",
                    false,
                    false
                ),
                (
                    "brew:mongodb/brew/mongodb-community".into(),
                    None,
                    Some("8.0.4"),
                    "8.0.5",
                    true,
                    false
                ),
                (
                    "brew-cask:codexbar".into(),
                    Some("CodexBar"),
                    Some("0.87.0"),
                    "0.88.1",
                    false,
                    false
                ),
                (
                    "brew-cask:tailscale-app".into(),
                    Some("Tailscale"),
                    Some("1.98.8"),
                    "1.106.7",
                    false,
                    true
                ),
            ]
        );
    }

    #[test]
    fn asks_mise_only_about_what_homebrew_cannot_report() {
        let status: BootstrapStatus = serde_json::from_value(json!({ "packages": {
            "brew": { "available": true, "packages": [
                { "package": "jq", "state": "installed", "installed_version": "1.8.0" },
                { "package": "wget", "state": "missing" },
            ] },
            "brew-cask": { "available": true, "packages": [
                { "package": "ghostty", "state": "installed", "installed_version": "1.3.1" },
            ] },
            "apt": { "available": true, "packages": [
                { "package": "curl", "state": "installed", "installed_version": "8.0" },
            ] },
        } }))
        .unwrap();
        let specs = |homebrew| {
            declared_packages(&status, homebrew)
                .iter()
                .map(|(package, _)| package.spec())
                .collect::<Vec<_>>()
        };
        assert_eq!(specs(true), ["brew-cask:ghostty"]);
        assert_eq!(specs(false), ["brew:jq", "brew-cask:ghostty"]);
    }

    #[test]
    fn reads_mise_dry_run() {
        let formula = |name: &str| package(PackageOwner::Mise, PackageKind::Formula, name);
        let cask = |name: &str| package(PackageOwner::Mise, PackageKind::Cask, name);
        let declared = [
            (
                formula("mongodb/brew/mongodb-community"),
                "8.0.4".to_owned(),
            ),
            (formula("jq"), "1.8.0".to_owned()),
            (cask("ghostty"), "1.3.1".to_owned()),
            (cask("tailscale-app"), "1.98.8".to_owned()),
        ];
        let plan = "pour oniguruma/6.9.11 (dependency)\n\
            pour jq/1.8.1 (requested)\n\
            build mongodb-community/8.0.5 from source (requested, no bottle)\n\
            install cask ghostty/1.4.0\n\
            link app /Applications/Ghostty.app\n\
            install cask tailscale-app/1.106.7\n\
            install pkg Tailscale.pkg\n\
            install cask someone-elses/1.0\n\
            install pkg Other.pkg\n";
        let seen: Vec<_> = parse_upgrade_plan(plan, &declared)
            .into_iter()
            .map(|update| (update.package.spec(), update.latest, update.needs_terminal))
            .collect();
        assert_eq!(
            seen,
            [
                ("brew:jq".into(), "1.8.1".into(), false),
                (
                    "brew:mongodb/brew/mongodb-community".into(),
                    "8.0.5".into(),
                    false
                ),
                ("brew-cask:ghostty".into(), "1.4.0".into(), false),
                ("brew-cask:tailscale-app".into(), "1.106.7".into(), true),
            ]
        );
    }

    #[test]
    fn each_owner_upgrades_its_own() {
        let commands = package_upgrades(&[
            package(PackageOwner::Homebrew, PackageKind::Cask, "obsidian"),
            package(PackageOwner::Mise, PackageKind::Cask, "ghostty"),
            package(PackageOwner::Homebrew, PackageKind::Formula, "biome"),
        ])
        .unwrap();
        let lines: Vec<_> = commands
            .iter()
            .map(|command| match command {
                PackageUpgrade::Homebrew(arguments) => format!("brew {}", arguments.join(" ")),
                PackageUpgrade::Mise(command) => command.display(),
            })
            .collect();
        assert_eq!(
            lines,
            [
                "brew upgrade --formula biome",
                "brew upgrade --cask obsidian",
                "mise bootstrap packages upgrade --yes brew-cask:ghostty",
            ]
        );
        assert!(
            package_upgrades(&[package(
                PackageOwner::Homebrew,
                PackageKind::Cask,
                "--force"
            )])
            .is_err()
        );
    }
}
