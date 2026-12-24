//! Parses JSON captured from real mise (see `fixtures/<version>/`, produced by
//! `scripts/capture-mise-fixtures.sh`). Every check runs against each captured
//! version, so a change in mise's output shape anywhere in the supported range
//! (2026.7.18 minimum, 2026.10 recommended) fails here rather than in the app.
use std::path::PathBuf;

use powermise_mise::{
    AuditReport, ConfigFile, Doctor, EnvReport, MiseVersion, OutdatedReport, RegistryEntry,
    RemoteVersion, Task, ToolInfo, ToolInventory, is_untrusted_error, parse_settings,
    parse_task_details, parse_token_status, parse_trust_show,
};

/// Fixture sets, oldest first: the supported minimum, the recommended
/// version, and the newest one checked.
const VERSIONS: &[&str] = &["2026.7.18", "2026.10.10", "2026.12.15"];

/// The sets with what mise 2026.10 added: `bootstrap` JSON and `mise vars`.
const BOOTSTRAP_VERSIONS: &[&str] = &["2026.10.10", "2026.12.15"];

fn dir(version: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(version)
}

fn text(version: &str, name: &str) -> String {
    let path = dir(version).join(name);
    std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

fn fixture<T: serde::de::DeserializeOwned>(version: &str, name: &str) -> T {
    serde_json::from_str(&text(version, name))
        .unwrap_or_else(|error| panic!("{version}/{name}: {error}"))
}

#[test]
fn ls_reports_versions_sources_and_install_state() {
    for version in VERSIONS {
        let global: ToolInventory = fixture(version, "ls-global.json");
        let jq = &global["jq"][0];
        assert_eq!(jq.version, "1.7.1", "{version}");
        assert!(jq.installed && jq.active, "{version}");
        assert!(
            jq.source
                .as_ref()
                .unwrap()
                .path
                .ends_with(".config/mise/config.toml"),
            "{version}"
        );

        let project: ToolInventory = fixture(version, "ls-project.json");
        let requested = project["jq"]
            .iter()
            .find(|entry| entry.requested_version.is_some() && entry.source.is_some())
            .unwrap_or_else(|| panic!("{version}: project jq request"));
        assert_eq!(
            requested.requested_version.as_deref(),
            Some("1.8"),
            "{version}"
        );
        assert!(project.contains_key("shellcheck"), "{version}");
    }
}

#[test]
fn outdated_reports_bumpable_versions() {
    for version in VERSIONS {
        let bump: OutdatedReport = fixture(version, "outdated-bump-global.json");
        assert_eq!(bump["jq"].current.as_deref(), Some("1.7.1"), "{version}");
        assert!(bump["jq"].bump.is_some(), "{version}");

        let project: OutdatedReport = fixture(version, "outdated-project.json");
        assert!(project.contains_key("shellcheck"), "{version}");
    }
}

#[test]
fn registry_and_remote_versions_parse() {
    for version in VERSIONS {
        let registry: Vec<RegistryEntry> = fixture(version, "registry-sample.json");
        let jq = registry.iter().find(|entry| entry.short == "jq").unwrap();
        assert!(!jq.backends.is_empty(), "{version}");
        assert!(jq.description.is_some(), "{version}");

        let versions: Vec<RemoteVersion> = fixture(version, "ls-remote-jq.json");
        assert!(
            versions.iter().any(|entry| entry.version == "1.7.1"),
            "{version}"
        );
    }
}

#[test]
fn project_config_tasks_and_doctor_parse() {
    for version in VERSIONS {
        let configs: Vec<ConfigFile> = fixture(version, "config-ls.json");
        assert!(configs[0].path.ends_with("code/app/mise.toml"), "{version}");
        assert_eq!(configs[0].tools, ["jq", "shellcheck"], "{version}");

        let tasks: Vec<Task> = fixture(version, "tasks-ls.json");
        let build = tasks.iter().find(|task| task.name == "build").unwrap();
        assert_eq!(build.description, "Build it", "{version}");
        assert_eq!(build.run, ["echo build"], "{version}");

        let doctor: Doctor = fixture(version, "doctor.json");
        assert!(MiseVersion::parse(&doctor.version).is_some(), "{version}");
        assert!(doctor.shell.is_some(), "{version}");
    }
}

#[test]
fn project_env_trust_and_task_details_parse() {
    for version in VERSIONS {
        let env: EnvReport = fixture(version, "env-extended.json");
        assert_eq!(env["APP_ENV"].value, "dev", "{version}");
        assert!(
            env["SECRET_TOKEN"]
                .source
                .as_ref()
                .unwrap()
                .ends_with("code/app/mise.toml"),
            "{version}"
        );

        let redacted: std::collections::BTreeMap<String, String> =
            fixture(version, "env-redacted.json");
        assert!(redacted.contains_key("SECRET_TOKEN"), "{version}");

        let trusted = parse_trust_show(&text(version, "trust-show-trusted.txt")).unwrap();
        assert!(trusted.trusted, "{version}");
        assert!(trusted.path.ends_with("code/app"), "{version}");
        assert!(
            !parse_trust_show(&text(version, "trust-show-untrusted.txt"))
                .unwrap()
                .trusted,
            "{version}"
        );
        assert!(
            is_untrusted_error(&text(version, "untrusted-error.txt")),
            "{version}"
        );

        let task: serde_json::Value = fixture(version, "task-info-deploy.json");
        let details = parse_task_details(&task);
        assert_eq!(details.name, "deploy", "{version}");
        assert_eq!(details.args.len(), 1, "{version}");
        assert_eq!(details.args[0].name, "env", "{version}");
        assert!(details.args[0].required, "{version}");
        assert_eq!(details.args[0].choices, ["staging", "prod"], "{version}");
        assert_eq!(details.flags.len(), 1, "{version}");
        assert_eq!(details.flags[0].usage, "--dry-run", "{version}");
        assert!(!details.flags[0].takes_value, "{version}");
    }
}

#[test]
fn fixture_sets_stay_in_the_supported_range() {
    let newest = MiseVersion::parse(VERSIONS.last().unwrap()).unwrap();
    assert_eq!(
        MiseVersion::parse(VERSIONS[0]).unwrap(),
        MiseVersion::MINIMUM
    );
    assert!(newest >= MiseVersion::RECOMMENDED);
}

#[test]
fn mise_versions_compare_against_the_minimum() {
    let installed = MiseVersion::parse("2026.7.18 macos-arm64 (2026-07-30)").unwrap();
    assert_eq!(installed, MiseVersion::MINIMUM);
    assert!(MiseVersion::parse("2026.10.10").unwrap() > MiseVersion::MINIMUM);
    assert!(MiseVersion::parse("2025.12.0").unwrap() < MiseVersion::MINIMUM);
    assert_eq!(MiseVersion::parse("not a version"), None);
    assert!(MiseVersion::RECOMMENDED > MiseVersion::MINIMUM);
    assert!(installed < MiseVersion::RECOMMENDED);
}

#[test]
fn bootstrap_plan_and_status_parse() {
    use powermise_mise::{BootstrapPlan, BootstrapStatus};
    for version in BOOTSTRAP_VERSIONS {
        let plan: BootstrapPlan = fixture(version, "bootstrap-plan.json");
        let hello = plan
            .resources
            .iter()
            .find(|resource| resource.id.name == "brew:hello")
            .unwrap();
        assert_eq!(hello.id.kind, "package", "{version}");
        assert_eq!(hello.action, "create", "{version}");
        assert!(plan.summary.create >= 1, "{version}");

        let status: BootstrapStatus = fixture(version, "bootstrap-status.json");
        let brew = &status.packages["brew"];
        assert!(
            brew.packages
                .iter()
                .any(|package| package.package == "hello" && package.state == "missing"),
            "{version}"
        );
        assert!(
            status
                .tools
                .iter()
                .any(|tool| tool.tool == "jq" && tool.installed),
            "{version}"
        );
    }
}

#[test]
fn settings_prunable_versions_and_token_status_parse() {
    for version in VERSIONS {
        let json: serde_json::Value = fixture(version, "settings-all.json");
        let settings = parse_settings(&json);
        let jobs = settings
            .iter()
            .find(|setting| setting.key == "jobs")
            .unwrap();
        assert_eq!(jobs.value, 4, "{version}");
        assert_eq!(jobs.kind, "number", "{version}");
        assert!(
            jobs.source
                .as_deref()
                .is_some_and(|source| source.ends_with("config.toml")),
            "{version}"
        );
        // Nested groups flatten to dotted keys; unset ones have no source.
        let gh_cli = settings
            .iter()
            .find(|setting| setting.key == "github.gh_cli_tokens")
            .unwrap();
        assert_eq!(gh_cli.source, None, "{version}");
        // 2026.10 marks deprecated settings in their description; 2026.7 doesn't.
        let keep_download = settings
            .iter()
            .find(|setting| setting.key == "always_keep_download")
            .unwrap();
        assert_eq!(
            keep_download.deprecated,
            *version != "2026.7.18",
            "{version}"
        );

        let prunable: ToolInventory = fixture(version, "ls-prunable.json");
        assert_eq!(prunable["jq"][0].version, "1.6", "{version}");
        assert!(!prunable["jq"][0].active, "{version}");

        let token = parse_token_status(&text(version, "token-github-none.txt")).unwrap();
        assert_eq!(token.host, "github.com", "{version}");
        assert_eq!(token.token, None, "{version}");
    }
}

#[test]
fn doctor_reports_mise_directories() {
    for version in VERSIONS {
        let doctor: Doctor = fixture(version, "doctor.json");
        let dirs = doctor.dirs.unwrap_or_else(|| panic!("{version}: no dirs"));
        assert!(
            dirs.state.ends_with("mise"),
            "{version}: {}",
            dirs.state.display()
        );
        assert!(dirs.cache.to_string_lossy().contains("mise"), "{version}");
    }
}

#[test]
fn tool_info_reports_backend_options_and_verification() {
    for version in VERSIONS {
        let info: powermise_mise::ToolInfo = fixture(version, "tool-jq.json");
        assert_eq!(info.backend, "aqua:jqlang/jq", "{version}");
        assert_eq!(info.installed_versions, ["1.7.1"], "{version}");
        assert!(info.tool_options.contains_key("install_env"), "{version}");
        let kinds: Vec<_> = info
            .security
            .iter()
            .map(|check| check.kind.as_str())
            .collect();
        assert_eq!(kinds, ["checksum", "github_attestations"], "{version}");
        assert_eq!(info.security[0].details["algorithm"], "sha256", "{version}");
    }
}

#[test]
fn lock_changes_and_vars_parse() {
    for version in VERSIONS {
        let changes: Vec<powermise_mise::LockChange> = fixture(version, "lock-dry-run.json");
        let jq = changes.iter().find(|change| change.name == "jq").unwrap();
        assert!(jq.old_versions.is_empty(), "{version}");
        assert_eq!(jq.new_versions, ["1.8.2"], "{version}");
    }
    // `mise vars` arrived in 2026.10.6.
    for version in BOOTSTRAP_VERSIONS {
        let vars = powermise_mise::parse_vars(&text(version, "vars-ls.txt"));
        assert_eq!(vars.len(), 2, "{version}");
        assert_eq!(vars[0].name, "region", "{version}");
        assert_eq!(vars[0].value, "us-east-1", "{version}");
        assert!(
            vars[0]
                .source
                .as_deref()
                .is_some_and(|source| source.ends_with("mise.toml")),
            "{version}"
        );
        assert_eq!(vars[1].value, "http://localhost", "{version}");
    }
}

#[test]
fn machine_status_flattens_captured_bootstrap_status() {
    for version in BOOTSTRAP_VERSIONS {
        let json: serde_json::Value = fixture(version, "bootstrap-status.json");
        let sections = powermise_mise::parse_machine_status(&json);
        let packages = sections
            .iter()
            .find(|section| section.id == "packages")
            .unwrap();
        assert_eq!(packages.items[0].name, "brew:hello", "{version}");
        let tools = sections
            .iter()
            .find(|section| section.id == "tools")
            .unwrap();
        assert!(
            tools.items.iter().any(|item| item.name == "jq"),
            "{version}"
        );
        // Parts with nothing configured are left out.
        assert!(
            !sections.iter().any(|section| section.id == "repos"),
            "{version}"
        );
    }
}

#[test]
fn newer_mise_reports_problems_notices_and_task_history() {
    let audit: AuditReport = fixture("2026.12.15", "audit.json");
    let problem = &audit.vulnerabilities[0];
    assert_eq!(problem.tool, "npm:lodash");
    assert_eq!(problem.severity.as_deref(), Some("medium"));
    assert_eq!(problem.fixed, ["4.17.21"]);
    assert_eq!(audit.unchecked[0].tool, "java");

    let retired: ToolInfo = fixture("2026.12.15", "tool-actionlint.json");
    assert!(retired.deprecated.unwrap().contains("mise use arbitre"));

    let tasks: Vec<Task> = fixture("2026.12.15", "tasks-history.json");
    let task = |name: &str| tasks.iter().find(|task| task.name == name).unwrap();
    assert_eq!(task("types").tags, ["checks", "ci"]);
    assert_eq!(
        task("lint")
            .history
            .as_ref()
            .unwrap()
            .last_status
            .as_deref(),
        Some("ok")
    );
    let failed = task("types").history.as_ref().unwrap();
    assert_eq!(failed.last_status.as_deref(), Some("failed"));
    assert_eq!((failed.runs, failed.failures), (1, 1));
    assert!(task("build").history.is_none());

    // Older mise says nothing about any of it.
    let older: Vec<Task> = fixture("2026.7.18", "tasks-ls.json");
    assert!(
        older
            .iter()
            .all(|task| task.tags.is_empty() && task.history.is_none())
    );
}
