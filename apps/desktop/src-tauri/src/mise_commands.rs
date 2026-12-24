//! The mise companion: read what mise manages through its JSON commands, and
//! change it only by running mise itself. Changes run as background jobs that
//! stream output to the window, can be cancelled, and are kept in an activity
//! log with the exact command line.
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};

use powermise_mise::{
    Doctor, ImportSource, MiseClient, MiseCommand, MiseVersion, OutdatedReport, PackageUpgrade,
    RegistryEntry, RemoteVersion, RunOutcome, ToolInventory, run_program,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{CommandResult, find_mise, home_dir, machine::MiseInstaller, message};

/// Running jobs, the activity log, and the cached registry.
#[derive(Default)]
pub struct MiseState {
    next_job: AtomicU64,
    running: Mutex<HashMap<u64, Arc<AtomicBool>>>,
    activity: Mutex<Vec<ActivityEntry>>,
    registry: Mutex<Option<Vec<RegistryEntry>>>,
}

/// How many finished commands the activity log keeps across launches.
const ACTIVITY_LIMIT: usize = 500;

fn activity_path() -> Option<PathBuf> {
    crate::layout()
        .ok()
        .map(|layout| layout.state.join("activity.json"))
}

impl MiseState {
    /// Starts with the activity log saved by earlier launches. Commands still
    /// running when powermise quit are marked as interrupted.
    pub fn load() -> Self {
        let mut activity: Vec<ActivityEntry> = activity_path()
            .and_then(|path| std::fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        for entry in activity
            .iter_mut()
            .filter(|entry| entry.finished_at.is_none())
        {
            entry.finished_at = Some(entry.started_at);
            entry.error = Some("powermise closed before this finished".into());
        }
        let next = activity.iter().map(|entry| entry.id).max().unwrap_or(0);
        Self {
            next_job: AtomicU64::new(next),
            activity: Mutex::new(activity),
            ..Self::default()
        }
    }

    /// Keeps a change powermise made itself (not by running a command) in
    /// History.
    pub(crate) fn record(&self, what: String) {
        let now = now_ms();
        if let Ok(mut activity) = self.activity.lock() {
            activity.push(ActivityEntry {
                id: self.next_job.fetch_add(1, Ordering::Relaxed) + 1,
                command: what,
                started_at: now,
                finished_at: Some(now),
                outcome: Some(RunOutcome {
                    success: true,
                    code: Some(0),
                    cancelled: false,
                }),
                error: None,
            });
        }
        self.save_activity();
    }

    /// Saves finished commands (the newest [`ACTIVITY_LIMIT`]). Best effort:
    /// a failed save only loses history.
    fn save_activity(&self) {
        let Some(path) = activity_path() else {
            return;
        };
        let Ok(activity) = self.activity.lock() else {
            return;
        };
        let finished: Vec<&ActivityEntry> = activity
            .iter()
            .filter(|entry| entry.finished_at.is_some())
            .collect();
        let kept = &finished[finished.len().saturating_sub(ACTIVITY_LIMIT)..];
        if let Ok(mut bytes) = serde_json::to_vec_pretty(kept) {
            bytes.push(b'\n');
            let _ = powermise_state::write_atomically(&path, &bytes);
        }
    }
}

/// The installed mise's version, for features newer releases add.
pub(crate) fn mise_version(client: &MiseClient) -> Option<MiseVersion> {
    client
        .version_info()
        .ok()
        .and_then(|info| MiseVersion::parse(&info.version))
}

fn has_global_scope(client: &MiseClient) -> bool {
    mise_version(client).is_some_and(|version| version >= MiseVersion::GLOBAL_SCOPE)
}

pub(crate) fn client() -> CommandResult<MiseClient> {
    let executable = find_mise().ok_or_else(|| {
        "mise is not installed. Install it from https://mise.jdx.dev, then try again.".to_owned()
    })?;
    let home = home_dir().ok_or("could not determine your home directory")?;
    Ok(MiseClient::new(executable, home))
}

/// Runs blocking mise work off the main thread.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> CommandResult<T> + Send + 'static,
) -> CommandResult<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(message)?
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MiseInfo {
    path: Option<PathBuf>,
    version: Option<String>,
    latest: Option<String>,
    minimum: String,
    recommended: String,
    /// Whether the installed mise is new enough for powermise at all.
    supported: bool,
    /// Whether it meets the recommended version, so every feature is on.
    recommended_met: bool,
    /// Whether it has `mise audit`, the security check.
    can_audit: bool,
    /// Whether `latest` is newer than the installed version.
    update_available: bool,
    /// Who updates mise when `mise self-update` is turned off for this install.
    updater: Option<powermise_mise::MiseUpdater>,
}

#[tauri::command]
pub async fn mise_info() -> CommandResult<MiseInfo> {
    blocking(|| {
        let minimum = MiseVersion::MINIMUM.to_string();
        let recommended = MiseVersion::RECOMMENDED.to_string();
        let Ok(client) = client() else {
            return Ok(MiseInfo {
                path: None,
                version: None,
                latest: None,
                minimum,
                recommended,
                supported: false,
                recommended_met: false,
                can_audit: false,
                update_available: false,
                updater: None,
            });
        };
        let info = client.version_info().ok();
        let installed = info
            .as_ref()
            .and_then(|info| MiseVersion::parse(&info.version));
        Ok(MiseInfo {
            path: Some(client.executable().to_path_buf()),
            version: info.as_ref().map(|info| info.version.clone()),
            update_available: installed.is_some_and(|installed| {
                info.as_ref()
                    .and_then(|info| info.latest.as_deref())
                    .and_then(MiseVersion::parse)
                    .is_some_and(|latest| latest > installed)
            }),
            updater: Some(powermise_mise::mise_updater(client.executable())),
            latest: info.and_then(|info| info.latest),
            minimum,
            recommended,
            supported: installed.is_some_and(|version| version >= MiseVersion::MINIMUM),
            recommended_met: installed.is_some_and(|version| version >= MiseVersion::RECOMMENDED),
            can_audit: installed.is_some_and(|version| version >= MiseVersion::AUDIT),
        })
    })
    .await
}

#[tauri::command]
pub async fn installed_tools() -> CommandResult<ToolInventory> {
    blocking(|| client()?.tools(None).map_err(message)).await
}

/// What's outdated in the global config. On mise 2026.10.7+ this excludes
/// project configs that happen to live in the home folder.
#[tauri::command]
pub async fn outdated_tools() -> CommandResult<OutdatedReport> {
    blocking(|| {
        let client = client()?;
        if has_global_scope(&client) {
            client.outdated_global()
        } else {
            client.outdated(None)
        }
        .map_err(message)
    })
    .await
}

/// `mise tool --json`: backend, options, and how downloads are verified.
#[tauri::command]
pub async fn tool_info(tool: String) -> CommandResult<powermise_mise::ToolInfo> {
    blocking(move || client()?.tool_info(&tool).map_err(message)).await
}

/// The backends this mise can install from.
#[tauri::command]
pub async fn backends() -> CommandResult<Vec<String>> {
    blocking(|| client()?.backends().map_err(message)).await
}

#[tauri::command]
pub async fn registry(app: AppHandle) -> CommandResult<Vec<RegistryEntry>> {
    if let Some(cached) = app
        .state::<MiseState>()
        .registry
        .lock()
        .map_err(message)?
        .clone()
    {
        return Ok(cached);
    }
    let entries = blocking(|| client()?.registry().map_err(message)).await?;
    *app.state::<MiseState>().registry.lock().map_err(message)? = Some(entries.clone());
    Ok(entries)
}

#[tauri::command]
pub async fn remote_versions(tool: String) -> CommandResult<Vec<RemoteVersion>> {
    blocking(move || client()?.remote_versions(&tool).map_err(message)).await
}

#[tauri::command]
pub async fn doctor() -> CommandResult<Doctor> {
    blocking(|| {
        let mut doctor = client()?.doctor().map_err(message)?;
        // doctor only knows the shell it runs in, and the app isn't in one.
        doctor.activated = doctor.activated || crate::shell::is_on();
        Ok(doctor)
    })
    .await
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

/// A change the window can ask for. Each maps to exactly one mise command.
#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MiseAction {
    UseGlobal {
        tool: String,
        version: String,
    },
    UnuseGlobal {
        tool: String,
    },
    Uninstall {
        tool: String,
        version: String,
    },
    /// Always the tools you saw and picked, never "everything".
    Upgrade {
        tools: Vec<String>,
    },
    UpgradeProject {
        project: PathBuf,
        tools: Vec<String>,
    },
    /// Global tools and Homebrew packages, apps, and fonts, each upgraded by
    /// whoever installed it (src/packages.rs). Also only what you picked.
    UpgradeAll {
        tools: Vec<String>,
        packages: Vec<powermise_mise::PackageRef>,
    },
    SelfUpdate,
    /// Updates mise with the package manager that installed it.
    UpdateMiseWithManager,
    /// Newer versions of tools macOS ships (src/newer_tools.rs): install the
    /// Homebrew packages just added to `conf.d/powermise-system.toml`, and
    /// make the latest Ruby your global one.
    UseNewerTools {
        ids: Vec<String>,
        ruby: bool,
    },
    /// The fix for a missing developer basic (src/system.rs), by check id.
    SystemFix {
        id: String,
    },
    // Project actions run inside the project folder.
    InstallProject {
        project: PathBuf,
    },
    TrustProject {
        project: PathBuf,
    },
    RunTask {
        project: PathBuf,
        task: String,
        args: Vec<String>,
    },
    UseInProject {
        project: PathBuf,
        tool: String,
        version: String,
    },
    SetEnv {
        project: PathBuf,
        key: String,
        value: String,
        /// The config file to write; `None` means the project's `mise.toml`.
        file: Option<PathBuf>,
    },
    UnsetEnv {
        project: PathBuf,
        key: String,
        /// The config file that defines it.
        file: Option<PathBuf>,
    },
    // AI Setups: install what the config declares, and clean up afterwards.
    BootstrapPackagesAndTools,
    /// Installs a setup's packages and tools, then adds its MCP servers to
    /// the agents' configs (`mise dotfiles apply` for just those files).
    ApplySetup {
        name: String,
    },
    /// Installs the MCP Servers page's server tools and merges its servers
    /// into the agents' configs (src/mcp.rs).
    ApplyMcp,
    /// `skills add` for these agents (every skill in `source` when `skills`
    /// is empty).
    SkillsAdd {
        source: String,
        skills: Vec<String>,
        agents: Vec<String>,
        telemetry: bool,
    },
    SkillsRemove {
        name: String,
        telemetry: bool,
    },
    SkillsUpdate {
        telemetry: bool,
    },
    /// `mise skills sync --global`.
    SkillsSyncTools,
    /// Installs or removes a plugin with the agent's own CLI.
    AgentPlugin {
        agent: powermise_mise::AgentCli,
        id: String,
        remove: bool,
    },
    PruneTools,
    // Machine-wide.
    SetSetting {
        key: String,
        value: String,
    },
    UnsetSetting {
        key: String,
    },
    /// Brings one manager's versions of a tool into mise (`mise sync`, or
    /// `mise link` per version), and optionally makes its default yours.
    ImportVersions {
        source: ImportSource,
        tool: String,
        make_default: bool,
    },
    /// Import's dry run: what mise would install for these tools and
    /// packages, and the commands that would link versions and set defaults
    /// (mise has no dry run for those), without changing anything.
    ImportDryRun {
        versions: Vec<(ImportSource, String, bool)>,
        tools: Vec<(String, String)>,
        packages: Vec<String>,
    },
    /// Import: bring in versions from other managers (and their defaults),
    /// then install the tools and packages just added to the imported file.
    ApplyImport {
        versions: Vec<(ImportSource, String, bool)>,
        tools: Vec<(String, String)>,
        packages: Vec<String>,
    },
    /// `[tool_alias] <tool> = "core:<tool>"` in the global config, so mise's
    /// built-in installer wins over a same-named plugin.
    UseCoreInstaller {
        tool: String,
    },
    /// `mise use -g` for several `(tool, version)` pairs at once.
    UseGlobalMany {
        tools: Vec<(String, String)>,
    },
    Untrust {
        path: PathBuf,
    },
    Lock {
        project: PathBuf,
    },
    ConfigSet {
        project: PathBuf,
        file: PathBuf,
        key: String,
        value: String,
        value_type: Option<String>,
    },
    Generate {
        project: PathBuf,
        generator: powermise_mise::Generator,
        task: Option<String>,
    },
    Watch {
        project: PathBuf,
        task: String,
    },
    SetVar {
        project: PathBuf,
        name: String,
        value: String,
    },
    UnsetVar {
        project: PathBuf,
        name: String,
    },
    AddSetting {
        key: String,
        value: String,
    },
    ToolAutoUpdate {
        tool: String,
        on: bool,
    },
    BootstrapPreview {
        only: Option<String>,
    },
    BootstrapApply {
        only: Option<String>,
    },
    /// Moves config folders into the dotfiles folder and links them back.
    DotfilesAdd {
        paths: Vec<String>,
    },
    DotfilesSave,
    DotfilesSync,
    DotfilesRollback {
        checkpoint: u64,
        dry_run: bool,
    },
    DotfilesUndo,
    SetToolAlias {
        tool: String,
        alias: String,
        version: String,
    },
    UnsetToolAlias {
        tool: String,
        alias: String,
    },
    FormatConfig {
        project: PathBuf,
    },
    /// Relaunches an app so it picks up changed macOS settings
    /// (`killall <app>`). Only apps the settings catalog names.
    RelaunchApp {
        app: String,
    },
    UsePackage {
        spec: String,
    },
    DotfilesOriginSet {
        url: String,
    },
    CachePrune,
    CacheClear,
    Reshim,
    Link {
        tool: String,
        version: String,
        path: PathBuf,
    },
    /// Installs mise itself — the one action that doesn't run mise.
    InstallMise {
        installer: MiseInstaller,
    },
}

/// What a job runs: a mise command, or (to install mise) a package manager.
enum Job {
    Mise(MiseClient, MiseCommand),
    Program {
        program: PathBuf,
        arguments: Vec<String>,
        display: String,
    },
    /// Prints lines without running anything.
    Preview(Vec<String>),
    /// Jobs run one after another, stopping at the first that fails.
    Steps(Vec<Job>),
}

/// Shown in place of a command when a dry run has none to run.
const PREVIEW_ONLY: &str = "# Lists the commands Import would run; runs nothing";

/// One step, or several in order; `empty` is the error when there are none.
fn steps_job(mut steps: Vec<Job>, empty: &str) -> CommandResult<Job> {
    match steps.len() {
        0 => Err(empty.into()),
        1 => Ok(steps.remove(0)),
        _ => Ok(Job::Steps(steps)),
    }
}

/// The commands that bring versions over from other managers, each manager's
/// default after its links when it's kept.
fn import_commands(
    found: &[powermise_mise::DetectedImport],
    versions: &[(ImportSource, String, bool)],
) -> CommandResult<Vec<MiseCommand>> {
    let mut commands = Vec::new();
    for (source, tool, make_default) in versions {
        let Some(import) = found
            .iter()
            .find(|import| import.source == *source && &import.tool == tool)
        else {
            continue;
        };
        commands.extend(import.commands());
        if *make_default && let Some(version) = &import.default_version {
            commands.push(MiseCommand::use_global(tool, version).map_err(message)?);
        }
    }
    Ok(commands)
}

/// What other version managers have on this computer now.
fn found_imports() -> CommandResult<Vec<powermise_mise::DetectedImport>> {
    let home = home_dir().ok_or("could not determine your home directory")?;
    let installs = crate::machine::mise_installs_dir();
    Ok(powermise_mise::detect_imports(&home, installs.as_deref()))
}

/// What the dry run prints for version-manager picks.
fn preview_lines(commands: &[MiseCommand]) -> Vec<String> {
    std::iter::once(
        "mise has no dry run for linking versions, so these didn't run. Import would run:".into(),
    )
    .chain(
        commands
            .iter()
            .map(|command| format!("  {}", command.display())),
    )
    .collect()
}

impl Job {
    fn display(&self) -> String {
        match self {
            Self::Mise(_, command) => command.display(),
            Self::Program { display, .. } => display.clone(),
            Self::Preview(_) => PREVIEW_ONLY.into(),
            Self::Steps(steps) => steps
                .iter()
                .filter(|step| !matches!(step, Self::Preview(_)))
                .map(Job::display)
                .collect::<Vec<_>>()
                .join(" && "),
        }
    }
}

impl MiseAction {
    fn command(&self) -> CommandResult<MiseCommand> {
        match self {
            Self::UseGlobal { tool, version } => MiseCommand::use_global(tool, version),
            Self::UnuseGlobal { tool } => MiseCommand::unuse_global(tool),
            Self::Uninstall { tool, version } => MiseCommand::uninstall(tool, version),
            Self::Upgrade { tools } => match client() {
                Ok(client) if has_global_scope(&client) => MiseCommand::upgrade_global(tools),
                _ => MiseCommand::upgrade(tools),
            },
            Self::UpgradeProject { project, tools } => {
                let version = client().ok().and_then(|client| mise_version(&client));
                MiseCommand::upgrade_project(tools, project, version)
            }
            Self::SelfUpdate => Ok(MiseCommand::self_update()),
            Self::InstallProject { project } => Ok(MiseCommand::install_all().in_project(project)),
            Self::TrustProject { project } => Ok(MiseCommand::trust(project)),
            Self::RunTask {
                project,
                task,
                args,
            } => MiseCommand::run_task(task, args, project),
            Self::UseInProject {
                project,
                tool,
                version,
            } => MiseCommand::use_in_project(tool, version, project),
            Self::SetEnv {
                project,
                key,
                value,
                file,
            } => MiseCommand::set_env(key, value, file.as_deref(), project),
            Self::UnsetEnv { project, key, file } => {
                MiseCommand::unset_env(key, file.as_deref(), project)
            }
            Self::BootstrapPackagesAndTools => Ok(MiseCommand::bootstrap_packages_and_tools()),
            Self::PruneTools => Ok(MiseCommand::prune_tools()),
            Self::SetSetting { key, value } => MiseCommand::set_setting(key, value),
            Self::UnsetSetting { key } => MiseCommand::unset_setting(key),
            Self::UseGlobalMany { tools } => MiseCommand::use_global_many(tools),
            Self::UseCoreInstaller { tool } => {
                let global = crate::mise_config_dir()?.join("config.toml");
                return MiseCommand::use_core_installer(&global, tool).map_err(message);
            }
            Self::Untrust { path } => MiseCommand::untrust(path),
            Self::Lock { project } => Ok(MiseCommand::lock(project)),
            Self::ConfigSet {
                project,
                file,
                key,
                value,
                value_type,
            } => MiseCommand::config_set(project, file, key, value, value_type.as_deref()),
            Self::Generate {
                project,
                generator,
                task,
            } => MiseCommand::generate(project, *generator, task.as_deref()),
            Self::Watch { project, task } => MiseCommand::watch(task, project),
            Self::SetVar {
                project,
                name,
                value,
            } => MiseCommand::set_var(name, value, project),
            Self::UnsetVar { project, name } => MiseCommand::unset_var(name, project),
            Self::AddSetting { key, value } => MiseCommand::add_setting(key, value),
            Self::ToolAutoUpdate { tool, on } => MiseCommand::tool_auto_update(tool, *on),
            Self::BootstrapPreview { only } => MiseCommand::bootstrap_preview(only.as_deref()),
            Self::BootstrapApply { only } => MiseCommand::bootstrap_apply(only.as_deref()),
            Self::DotfilesAdd { paths } => {
                crate::machine::check_config_folders(paths)?;
                MiseCommand::dotfiles_add(paths)
            }
            Self::DotfilesSave => Ok(MiseCommand::dotfiles_save()),
            Self::DotfilesSync => Ok(MiseCommand::dotfiles_sync()),
            Self::DotfilesRollback {
                checkpoint,
                dry_run,
            } => Ok(MiseCommand::dotfiles_rollback(*checkpoint, *dry_run)),
            Self::DotfilesUndo => Ok(MiseCommand::dotfiles_undo()),
            Self::SetToolAlias {
                tool,
                alias,
                version,
            } => MiseCommand::set_tool_alias(tool, alias, version),
            Self::UnsetToolAlias { tool, alias } => MiseCommand::unset_tool_alias(tool, alias),
            Self::FormatConfig { project } => Ok(MiseCommand::format_config(project)),
            Self::UsePackage { spec } => MiseCommand::use_package(spec),
            Self::DotfilesOriginSet { url } => MiseCommand::dotfiles_origin_set(url),
            Self::CachePrune => Ok(MiseCommand::cache_prune()),
            Self::CacheClear => Ok(MiseCommand::cache_clear()),
            Self::Reshim => Ok(MiseCommand::reshim()),
            Self::Link {
                tool,
                version,
                path,
            } => MiseCommand::link(tool, version, path),
            Self::SkillsAdd {
                source,
                skills,
                agents,
                telemetry,
            } => return powermise_mise::skills_add(source, skills, agents, *telemetry),
            Self::SkillsRemove { name, telemetry } => {
                return powermise_mise::skills_remove(name, *telemetry);
            }
            Self::SkillsUpdate { telemetry } => Ok(powermise_mise::skills_update(*telemetry)),
            Self::SkillsSyncTools => Ok(MiseCommand::skills_sync_global()),
            Self::AgentPlugin { agent, id, remove } => {
                return if *remove {
                    agent.remove(id)
                } else {
                    agent.install(id)
                };
            }
            Self::InstallMise { .. }
            | Self::ImportVersions { .. }
            | Self::ImportDryRun { .. }
            | Self::ApplyImport { .. }
            | Self::RelaunchApp { .. }
            | Self::UpdateMiseWithManager
            | Self::SystemFix { .. }
            | Self::UseNewerTools { .. }
            | Self::UpgradeAll { .. }
            | Self::ApplyMcp
            | Self::ApplySetup { .. } => {
                return Err("this action doesn't run mise".into());
            }
        }
        .map_err(message)
    }

    fn job(&self) -> CommandResult<Job> {
        if let Self::RelaunchApp { app } = self {
            if !crate::macos::RELAUNCHABLE.contains(&app.as_str()) {
                return Err(format!("powermise doesn't relaunch {app}"));
            }
            let program = crate::find_program("killall")
                .or_else(|| Some(PathBuf::from("/usr/bin/killall")).filter(|path| path.is_file()))
                .ok_or("killall isn't available on this computer")?;
            return Ok(Job::Program {
                program,
                arguments: vec![app.clone()],
                display: format!(
                    "killall {}",
                    if app.contains(' ') {
                        format!("'{app}'")
                    } else {
                        app.clone()
                    }
                ),
            });
        }
        if let Self::ImportDryRun {
            versions,
            tools,
            packages,
        } = self
        {
            let mut steps = Vec::new();
            if !tools.is_empty() {
                steps.push(Job::Mise(
                    client()?,
                    MiseCommand::install_specs(tools, true).map_err(message)?,
                ));
            }
            if !packages.is_empty() {
                steps.push(Job::Mise(
                    client()?,
                    MiseCommand::packages_apply(packages, true).map_err(message)?,
                ));
            }
            if !versions.is_empty() {
                let commands = import_commands(&found_imports()?, versions)?;
                if !commands.is_empty() {
                    steps.push(Job::Preview(preview_lines(&commands)));
                }
            }
            return steps_job(steps, "nothing to check");
        }
        if let Self::ApplyImport {
            versions,
            tools,
            packages,
        } = self
        {
            let client = client()?;
            let mut steps = Vec::new();
            if !versions.is_empty() {
                steps.extend(
                    import_commands(&found_imports()?, versions)?
                        .into_iter()
                        .map(|command| Job::Mise(client.clone(), command)),
                );
            }
            if !tools.is_empty() {
                steps.push(Job::Mise(
                    client.clone(),
                    MiseCommand::install_specs(tools, false).map_err(message)?,
                ));
            }
            if !packages.is_empty() {
                steps.push(Job::Mise(
                    client,
                    MiseCommand::packages_apply(packages, false).map_err(message)?,
                ));
            }
            return steps_job(steps, "nothing to import");
        }
        if let Self::ImportVersions {
            source,
            tool,
            make_default,
        } = self
        {
            let client = client()?;
            let picked = [(*source, tool.clone(), *make_default)];
            let steps = import_commands(&found_imports()?, &picked)?
                .into_iter()
                .map(|command| Job::Mise(client.clone(), command))
                .collect();
            return steps_job(steps, "mise already has these versions");
        }
        if let Self::ApplySetup { name } = self {
            let client = client()?;
            let mut steps = vec![Job::Mise(
                client.clone(),
                MiseCommand::bootstrap_packages_and_tools(),
            )];
            let targets = crate::setups::mcp_targets(name)?;
            if !targets.is_empty() {
                steps.push(Job::Mise(
                    client.clone(),
                    MiseCommand::dotfiles_apply(&targets),
                ));
            }
            for command in crate::setups::plugin_installs(name)? {
                steps.push(Job::Mise(client.clone(), command));
            }
            return Ok(Job::Steps(steps));
        }
        if let Self::ApplyMcp = self {
            let client = client()?;
            let mut steps: Vec<Job> = crate::mcp::saved_apply_steps()?
                .into_iter()
                .map(|command| Job::Mise(client.clone(), command))
                .collect();
            return match steps.len() {
                0 => Err("no MCP servers are on".into()),
                1 => Ok(steps.remove(0)),
                _ => Ok(Job::Steps(steps)),
            };
        }
        if let Self::UseNewerTools { ids, ruby } = self {
            let client = client()?;
            let packages: Vec<String> = crate::newer_tools::formulas_for(ids)?
                .into_iter()
                .map(|formula| format!("brew:{formula}"))
                .collect();
            let mut steps = Vec::new();
            if !packages.is_empty() {
                steps.push(Job::Mise(
                    client.clone(),
                    MiseCommand::packages_apply(&packages, false).map_err(message)?,
                ));
            }
            if *ruby {
                steps.push(Job::Mise(
                    client,
                    MiseCommand::use_global("ruby", "latest").map_err(message)?,
                ));
            }
            return match steps.len() {
                0 => Err("nothing to update".into()),
                1 => Ok(steps.remove(0)),
                _ => Ok(Job::Steps(steps)),
            };
        }
        if let Self::UpgradeAll { tools, packages } = self {
            let mut steps = Vec::new();
            if !tools.is_empty() {
                let upgrade = Self::Upgrade {
                    tools: tools.clone(),
                };
                steps.push(upgrade.job()?);
            }
            for command in powermise_mise::package_upgrades(packages).map_err(message)? {
                steps.push(match command {
                    PackageUpgrade::Mise(command) => Job::Mise(client()?, command),
                    PackageUpgrade::Homebrew(arguments) => Job::Program {
                        program: crate::packages::brew()?,
                        display: format!("brew {}", arguments.join(" ")),
                        arguments,
                    },
                });
            }
            return steps_job(steps, "nothing to upgrade");
        }
        if let Self::SystemFix { id } = self {
            let plan = crate::system::fix_plan(id)?;
            if plan.terminal {
                return Err("this fix runs in your terminal".into());
            }
            let mut steps: Vec<Job> = plan
                .steps
                .into_iter()
                .map(|step| Job::Program {
                    program: step.program,
                    arguments: step.arguments,
                    display: step.display,
                })
                .collect();
            return Ok(if steps.len() == 1 {
                steps.remove(0)
            } else {
                Job::Steps(steps)
            });
        }
        if let Self::UpdateMiseWithManager = self {
            let mise = find_mise().ok_or("mise is not installed")?;
            let updater = powermise_mise::mise_updater(&mise);
            let (name, arguments) = updater
                .command()
                .ok_or("update mise the same way you installed it")?;
            let program = crate::find_program(name)
                .ok_or_else(|| format!("{name} isn't available on this computer"))?;
            return Ok(Job::Program {
                display: std::iter::once(name.to_owned())
                    .chain(arguments.iter().cloned())
                    .collect::<Vec<_>>()
                    .join(" "),
                program,
                arguments,
            });
        }
        if let Self::InstallMise { installer } = self {
            let program = installer.program().ok_or_else(|| {
                format!("{} isn't available on this computer", installer.display())
            })?;
            return Ok(Job::Program {
                program,
                arguments: installer.arguments(),
                display: installer.display(),
            });
        }
        Ok(Job::Mise(client()?, self.command()?))
    }
}

/// The exact command line an action runs, for confirmation sheets.
#[tauri::command]
pub fn describe_action(action: MiseAction) -> CommandResult<String> {
    // Named before its installer is found, so Welcome can offer it.
    if let MiseAction::InstallMise { installer } = action {
        return Ok(installer.display());
    }
    // The job that would run, so what's shown can't differ from what runs.
    Ok(action.job()?.display())
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEntry {
    id: u64,
    command: String,
    started_at: u64,
    finished_at: Option<u64>,
    outcome: Option<RunOutcome>,
    error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutputEvent {
    job_id: u64,
    stream: powermise_mise::Stream,
    text: String,
}

/// Emitted once per output line of a running job.
const OUTPUT_EVENT: &str = "mise-output";
/// Emitted with the finished [`ActivityEntry`] when a job ends.
const FINISHED_EVENT: &str = "mise-finished";

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or_default()
}

/// Starts an action and returns its job id immediately; output and the result
/// arrive as `mise-output` and `mise-finished` events.
#[tauri::command]
pub fn run_action(
    app: AppHandle,
    state: State<'_, MiseState>,
    action: MiseAction,
) -> CommandResult<u64> {
    let job = action.job()?;
    let id = state.next_job.fetch_add(1, Ordering::Relaxed) + 1;
    let cancel = Arc::new(AtomicBool::new(false));
    state
        .running
        .lock()
        .map_err(message)?
        .insert(id, cancel.clone());
    state.activity.lock().map_err(message)?.push(ActivityEntry {
        id,
        command: job.display(),
        started_at: now_ms(),
        finished_at: None,
        outcome: None,
        error: None,
    });

    std::thread::spawn(move || {
        let emit = |line: powermise_mise::OutputLine| {
            let _ = app.emit(
                OUTPUT_EVENT,
                OutputEvent {
                    job_id: id,
                    stream: line.stream,
                    text: line.text,
                },
            );
        };
        let result = run_job(&job, &cancel, &emit);
        let state = app.state::<MiseState>();
        if let Ok(mut running) = state.running.lock() {
            running.remove(&id);
        }
        // Installs change what the registry view shows as installed, not the
        // registry itself, so the cache stays valid.
        let finished = state.activity.lock().ok().and_then(|mut activity| {
            let entry = activity.iter_mut().find(|entry| entry.id == id)?;
            entry.finished_at = Some(now_ms());
            match result {
                Ok(outcome) => entry.outcome = Some(outcome),
                Err(error) => entry.error = Some(error.to_string()),
            }
            Some(entry.clone())
        });
        state.save_activity();
        if let Some(entry) = finished {
            let _ = app.emit(FINISHED_EVENT, entry);
        }
    });
    Ok(id)
}

/// Runs a job; steps run in order and stop at the first that doesn't succeed.
fn run_job(
    job: &Job,
    cancel: &Arc<AtomicBool>,
    emit: &dyn Fn(powermise_mise::OutputLine),
) -> Result<RunOutcome, powermise_mise::MiseAdapterError> {
    match job {
        Job::Mise(client, command) => client.run(command, cancel, emit),
        Job::Program {
            program, arguments, ..
        } => {
            let cwd = home_dir().unwrap_or_else(std::env::temp_dir);
            run_program(program, arguments, &cwd, cancel, emit)
        }
        Job::Preview(lines) => {
            for text in lines {
                emit(powermise_mise::OutputLine {
                    stream: powermise_mise::Stream::Stdout,
                    text: text.clone(),
                });
            }
            Ok(RunOutcome {
                success: true,
                code: Some(0),
                cancelled: false,
            })
        }
        Job::Steps(steps) => {
            let mut last = RunOutcome {
                success: true,
                code: Some(0),
                cancelled: false,
            };
            for step in steps {
                if !matches!(step, Job::Preview(_)) {
                    emit(powermise_mise::OutputLine {
                        stream: powermise_mise::Stream::Stdout,
                        text: format!("$ {}", step.display()),
                    });
                }
                last = run_job(step, cancel, emit)?;
                if !last.success {
                    break;
                }
            }
            Ok(last)
        }
    }
}

#[tauri::command]
pub fn cancel_job(state: State<'_, MiseState>, job_id: u64) -> CommandResult<()> {
    if let Some(cancel) = state.running.lock().map_err(message)?.get(&job_id) {
        cancel.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// Every command powermise ran, newest first — kept across launches.
#[tauri::command]
pub fn activity(state: State<'_, MiseState>) -> CommandResult<Vec<ActivityEntry>> {
    let mut entries = state.activity.lock().map_err(message)?.clone();
    entries.reverse();
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use powermise_mise::{DetectedImport, ImportVersion};

    fn import(source: ImportSource, tool: &str, versions: &[&str]) -> DetectedImport {
        DetectedImport {
            source,
            tool: tool.into(),
            versions: versions
                .iter()
                .map(|version| ImportVersion {
                    version: (*version).into(),
                    path: PathBuf::from(format!("/Users/demo/versions/{version}")),
                    in_mise: false,
                })
                .collect(),
            default_version: versions.last().map(|version| (*version).into()),
        }
    }

    fn found() -> Vec<DetectedImport> {
        vec![
            import(ImportSource::Nvm, "node", &["18.20.4", "20.11.1"]),
            import(ImportSource::Rbenv, "ruby", &["3.3.5"]),
        ]
    }

    #[test]
    fn versions_become_link_and_default_commands() {
        let picks = [
            (ImportSource::Nvm, "node".to_owned(), true),
            (ImportSource::Rbenv, "ruby".to_owned(), false),
        ];
        let commands: Vec<_> = import_commands(&found(), &picks)
            .unwrap()
            .iter()
            .map(MiseCommand::display)
            .collect();
        assert_eq!(
            commands,
            [
                "mise sync node --nvm",
                "mise use -g node@20.11.1",
                "mise link ruby@3.3.5 /Users/demo/versions/3.3.5",
            ]
        );
    }

    /// A pick of only version managers still previews, and runs nothing.
    #[test]
    fn a_preview_prints_the_commands_and_runs_nothing() {
        let picks = [(ImportSource::Nvm, "node".to_owned(), true)];
        let commands = import_commands(&found(), &picks).unwrap();
        let job = Job::Preview(preview_lines(&commands));
        assert_eq!(job.display(), PREVIEW_ONLY);

        let printed = std::cell::RefCell::new(Vec::new());
        let outcome = run_job(&job, &Arc::new(AtomicBool::new(false)), &|line| {
            printed.borrow_mut().push(line.text);
        })
        .unwrap();
        assert!(outcome.success);
        assert_eq!(
            printed.borrow()[1..],
            ["  mise sync node --nvm", "  mise use -g node@20.11.1"]
        );
    }

    /// Actions made of several commands have no single mise command, but the
    /// confirmation sheet can't start without their text.
    #[test]
    fn multi_step_actions_can_be_described() {
        if client().is_err() {
            return; // no mise on this computer
        }
        let tools = vec![("node".to_owned(), "22.1.0".to_owned())];
        let packages = vec!["brew:tmux".to_owned()];
        assert_eq!(
            describe_action(MiseAction::ImportDryRun {
                versions: vec![],
                tools: tools.clone(),
                packages: packages.clone(),
            })
            .unwrap(),
            "mise install --dry-run node@22.1.0 && mise bootstrap packages apply --dry-run brew:tmux"
        );
        assert_eq!(
            describe_action(MiseAction::ApplyImport {
                versions: vec![],
                tools,
                packages,
            })
            .unwrap(),
            "mise install node@22.1.0 && mise bootstrap packages apply --yes brew:tmux"
        );
    }

    /// Tools go through mise, and Homebrew's packages through Homebrew.
    #[test]
    fn upgrading_everything_names_each_thing() {
        use powermise_mise::{PackageKind, PackageOwner, PackageRef};
        if client().is_err() || crate::packages::brew().is_err() {
            return; // needs mise and Homebrew
        }
        let package = |kind, name: &str| PackageRef {
            owner: PackageOwner::Homebrew,
            kind,
            name: name.into(),
        };
        let command = describe_action(MiseAction::UpgradeAll {
            tools: vec!["jq".into()],
            packages: vec![
                package(PackageKind::Cask, "obsidian"),
                package(PackageKind::Formula, "biome"),
            ],
        })
        .unwrap();
        assert!(command.starts_with("mise upgrade "), "{command}");
        assert!(
            command.ends_with("&& brew upgrade --formula biome && brew upgrade --cask obsidian"),
            "{command}"
        );
        let nothing = MiseAction::UpgradeAll {
            tools: vec![],
            packages: vec![],
        };
        assert!(describe_action(nothing).is_err());
    }
}
