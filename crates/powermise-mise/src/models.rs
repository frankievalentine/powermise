//! Typed models of mise's `--json` output. Fields mise may omit are optional or
//! defaulted, and unknown fields are ignored, so newer mise releases that add
//! data keep parsing. Shapes are pinned by fixtures captured from real mise
//! (`tests/fixtures`).
use std::{collections::BTreeMap, path::PathBuf};

use serde::{Deserialize, Serialize};

/// The config file that requested a tool version.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ConfigSource {
    /// The config format, for example `mise.toml` or `.tool-versions`.
    #[serde(rename = "type")]
    pub kind: String,
    pub path: PathBuf,
}

/// `mise tool --json <tool>`: how a tool installs and how its downloads are
/// verified.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct ToolInfo {
    /// For example `aqua:jqlang/jq`.
    pub backend: String,
    #[serde(default)]
    pub description: Option<String>,
    /// The tool's homepage (2026.10+).
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub installed_versions: Vec<String>,
    #[serde(default)]
    pub requested_versions: Option<Vec<String>>,
    #[serde(default)]
    pub active_versions: Option<Vec<String>>,
    #[serde(default)]
    pub config_source: Option<ConfigSource>,
    /// Backend options; unset ones are `null`.
    #[serde(default)]
    pub tool_options: BTreeMap<String, serde_json::Value>,
    #[serde(default)]
    pub security: Vec<SecurityCheck>,
    /// Why the registry says to move off this tool, and to what (2026.12.9+).
    #[serde(default)]
    pub deprecated: Option<String>,
}

/// `mise audit --json` (2026.11.12+): published vulnerabilities, from OSV.dev,
/// in the tool versions a config asks for.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct AuditReport {
    pub vulnerabilities: Vec<Vulnerability>,
    /// Tools from sources OSV.dev has no data for.
    #[serde(default)]
    pub unchecked: Vec<UncheckedTool>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Vulnerability {
    pub tool: String,
    pub version: String,
    /// The advisory's OSV.dev id, for example `GHSA-29mw-wpgm-hmr9`.
    pub id: String,
    /// Its other names, such as a CVE number.
    #[serde(default)]
    pub aliases: Vec<String>,
    /// `low`, `medium`, `high`, or `critical`; absent when nobody rated it.
    #[serde(default)]
    pub severity: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
    /// Versions that fix it. Often empty, even when a newer release does.
    #[serde(default)]
    pub fixed: Vec<String>,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct UncheckedTool {
    pub tool: String,
    #[serde(default)]
    pub version: Option<String>,
}

/// One way mise verifies a tool's downloads: `checksum`,
/// `github_attestations`, `slsa`, `cosign`, `minisign`, `gpg`, …
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct SecurityCheck {
    #[serde(rename = "type")]
    pub kind: String,
    /// Check-specific details, such as the algorithm or signer workflow.
    #[serde(flatten)]
    pub details: BTreeMap<String, serde_json::Value>,
}

/// One version of a tool from `mise ls --json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ToolVersion {
    pub version: String,
    /// The version a config file asked for (`"1.8"` resolving to `"1.8.2"`).
    #[serde(default)]
    pub requested_version: Option<String>,
    pub install_path: PathBuf,
    /// Absent for installed versions no config file requests.
    #[serde(default)]
    pub source: Option<ConfigSource>,
    #[serde(default)]
    pub installed: bool,
    #[serde(default)]
    pub active: bool,
}

/// `mise ls --json`: versions by tool name.
pub type ToolInventory = BTreeMap<String, Vec<ToolVersion>>;

/// One entry of `mise outdated --json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct OutdatedTool {
    pub name: String,
    #[serde(default)]
    pub requested: Option<String>,
    /// The installed version, or `None` when the requested one is missing.
    #[serde(default)]
    pub current: Option<String>,
    /// With `--bump`: the newer version that would replace a pinned request.
    #[serde(default)]
    pub bump: Option<String>,
    pub latest: String,
    #[serde(default)]
    pub source: Option<ConfigSource>,
}

/// `mise outdated --json`: outdated tools by name.
pub type OutdatedReport = BTreeMap<String, OutdatedTool>;

/// One tool of `mise registry --json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct RegistryEntry {
    pub short: String,
    #[serde(default)]
    pub backends: Vec<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
    /// The commands the tool puts on `PATH`.
    #[serde(default)]
    pub bins: Vec<String>,
}

/// One version of `mise ls-remote --json <tool>`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct RemoteVersion {
    pub version: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub release_url: Option<String>,
}

/// One config file of `mise config ls --json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ConfigFile {
    pub path: PathBuf,
    #[serde(default)]
    pub tools: Vec<String>,
}

/// One task of `mise tasks ls --json` (the fields powermise shows).
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Task {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    pub source: PathBuf,
    #[serde(default)]
    pub dir: Option<PathBuf>,
    #[serde(default)]
    pub hide: bool,
    #[serde(default)]
    pub run: Vec<String>,
    /// Tasks that run first: names, or `name arg…` strings and arrays.
    #[serde(default)]
    pub depends: Vec<serde_json::Value>,
    /// Needs a real terminal (it reads input).
    #[serde(default)]
    pub interactive: bool,
    /// Files whose changes make the task stale; what `mise watch` watches.
    #[serde(default)]
    pub sources: Vec<String>,
    /// Labels the config groups tasks by (2026.11.2+).
    #[serde(default)]
    pub tags: Vec<String>,
    /// Absent until the task has run, and before mise 2026.11.7.
    #[serde(default)]
    pub history: Option<TaskHistory>,
}

/// How a task's runs on this computer went.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct TaskHistory {
    #[serde(default)]
    pub runs: u64,
    #[serde(default)]
    pub failures: u64,
    #[serde(default)]
    pub median_ms: Option<u64>,
    #[serde(default)]
    pub last_ms: Option<u64>,
    /// `ok`, `failed`, `cached`, `skipped`, or `cancelled`.
    #[serde(default)]
    pub last_status: Option<String>,
    /// ISO 8601.
    #[serde(default)]
    pub last_started_at: Option<String>,
}

/// `mise doctor --json` (the fields powermise shows).
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct Doctor {
    pub version: String,
    /// Whether `mise activate` is hooked into the current shell.
    #[serde(default)]
    pub activated: bool,
    #[serde(default)]
    pub shims_on_path: bool,
    #[serde(default)]
    pub self_update_available: bool,
    #[serde(default)]
    pub config_files: Vec<PathBuf>,
    #[serde(default)]
    pub errors: Vec<String>,
    #[serde(default)]
    pub warnings: Vec<String>,
    /// The shell mise was run from, when it can tell.
    #[serde(default)]
    pub shell: Option<ShellInfo>,
    /// Where mise keeps its cache, installs, shims, and state.
    #[serde(default)]
    pub dirs: Option<MiseDirs>,
    /// Config files the person told mise to ignore (`mise trust --ignore`).
    #[serde(default)]
    pub ignored_config_files: Vec<PathBuf>,
}

/// The `dirs` section of `mise doctor --json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct MiseDirs {
    pub cache: PathBuf,
    pub config: PathBuf,
    pub data: PathBuf,
    pub shims: PathBuf,
    pub state: PathBuf,
}

/// The `shell` section of `mise doctor --json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ShellInfo {
    /// For example `/bin/zsh`.
    pub name: String,
    #[serde(default)]
    pub version: Option<String>,
}

/// `mise version --json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct VersionInfo {
    /// For example `2026.7.18 macos-arm64 (2026-07-30)`.
    pub version: String,
    #[serde(default)]
    pub latest: Option<String>,
}

/// `mise bootstrap plan --json`: what applying the config would change.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct BootstrapPlan {
    #[serde(default)]
    pub resources: Vec<PlanResource>,
    #[serde(default)]
    pub summary: PlanSummary,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct PlanResource {
    pub id: PlanResourceId,
    #[serde(default)]
    pub current: String,
    #[serde(default)]
    pub desired: String,
    /// `create`, `update`, `remove`, `unchanged`, or `unknown`.
    #[serde(default)]
    pub action: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct PlanResourceId {
    /// For example `package`, `tool`, `dotfile`, `service`.
    pub kind: String,
    /// For packages, `manager:package` (`brew:jq`).
    pub name: String,
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct PlanSummary {
    #[serde(default)]
    pub create: u32,
    #[serde(default)]
    pub update: u32,
    #[serde(default)]
    pub remove: u32,
    #[serde(default)]
    pub unchanged: u32,
    #[serde(default)]
    pub unknown: u32,
}

/// The parts of `mise bootstrap status --json` an AI setup needs: packages by
/// manager, and tools.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct BootstrapStatus {
    #[serde(default)]
    pub packages: BTreeMap<String, PackageManagerStatus>,
    #[serde(default)]
    pub tools: Vec<ToolStatus>,
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct PackageManagerStatus {
    /// Whether the manager (Homebrew, apt, WinGet, …) is on this machine.
    #[serde(default)]
    pub available: bool,
    #[serde(default)]
    pub packages: Vec<PackageStatus>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct PackageStatus {
    pub package: String,
    #[serde(default)]
    pub requested_version: String,
    /// `installed`, `missing`, `outdated`, …
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub installed_version: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ToolStatus {
    pub tool: String,
    #[serde(default)]
    pub requested_version: String,
    #[serde(default)]
    pub resolved_version: String,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub installed: bool,
}

/// A calendar version `YYYY.M.P` as mise numbers its releases.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Serialize)]
pub struct MiseVersion {
    pub year: u32,
    pub minor: u32,
    pub patch: u32,
}

impl MiseVersion {
    /// The oldest mise powermise supports: the release its `--json` contracts
    /// were captured from.
    pub const MINIMUM: Self = Self {
        year: 2026,
        minor: 7,
        patch: 18,
    };

    /// The release powermise recommends and is designed around. Older
    /// supported versions work, but features that need newer mise (for
    /// example `outdated --global`, auto-updates, `[vars]`) are disabled.
    pub const RECOMMENDED: Self = Self {
        year: 2026,
        minor: 10,
        patch: 0,
    };

    /// `outdated --global` and `upgrade --global`.
    pub const GLOBAL_SCOPE: Self = Self {
        year: 2026,
        minor: 10,
        patch: 7,
    };

    /// `outdated --no-global` and `upgrade --no-global`, which replace
    /// `--local` (deprecated here, removed in mise 2027.7.0).
    pub const NO_GLOBAL_SCOPE: Self = Self {
        year: 2026,
        minor: 10,
        patch: 22,
    };

    /// `mise audit`.
    pub const AUDIT: Self = Self {
        year: 2026,
        minor: 11,
        patch: 12,
    };

    /// `mise vars` (per-machine `[vars]` values).
    pub const VARS: Self = Self {
        year: 2026,
        minor: 10,
        patch: 6,
    };

    /// Parses the leading `YYYY.M.P` of a mise version string.
    pub fn parse(text: &str) -> Option<Self> {
        let mut parts = text.split_whitespace().next()?.split('.');
        let mut next = || parts.next()?.parse::<u32>().ok();
        Some(Self {
            year: next()?,
            minor: next()?,
            patch: next()?,
        })
    }
}

impl std::fmt::Display for MiseVersion {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}.{}.{}", self.year, self.minor, self.patch)
    }
}
