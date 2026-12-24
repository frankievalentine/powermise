// Demo state for machine-wide screens: settings, GitHub downloads, versions
// from other managers, and installing mise (`?nomise` starts without it).
import { enableIdiomatic } from "./demoProjects";
import { currentPlatform } from "../platform";
import type {
  ConfigFolder,
  DetectedImport,
  GlobalPackage,
  GithubStatus,
  ImportScan,
  InstalledProgram,
  InstallerOption,
  MiseAction,
  PackageRef,
  PackageUpdate,
  Setting,
  ShellConflict,
  ShellSetup,
  SystemCheck,
  NewerTool,
} from "../api";

const GLOBAL_CONFIG = "/Users/demo/.config/mise/config.toml";
const MISE_CONFIG_PRETTY = "~/.config/mise/config.toml";

/** Whether the demo machine has mise. `?nomise` shows the first-run install. */
const flags = new URLSearchParams(globalThis.location?.search ?? "");
export let demoHasMise = !flags.has("nomise");

/** `?notActivated`: the shell doesn't turn mise on yet. */
export let demoShellOn = !flags.has("notActivated") && demoHasMise;

/** `?offline`: installs and updates fail the way they do without internet.
 *  `?locked`: the shell's startup file can't be written. */
export const demoOffline = flags.has("offline");
/** `?allset`: nothing left for Welcome to do.
 *  `?nobasics`: git and the compiler are missing, until Welcome's fix has
 *  been "running" for a few seconds. */
let basics = !flags.has("nobasics");

function shellSetup(): ShellSetup {
  const platform = currentPlatform();
  const [shell, file, line] =
    platform === "darwin"
      ? ["zsh", "/Users/demo/.zshrc", 'eval "$(~/.local/bin/mise activate zsh)"']
      : platform === "win32"
        ? ["PowerShell", "C:\\Users\\demo\\Documents\\PowerShell\\profile.ps1", "(&mise activate pwsh) | Out-String | Invoke-Expression"]
        : ["bash", "/home/demo/.bashrc", 'eval "$(~/.local/bin/mise activate bash)"'];
  const files = platform === "win32" ? [file.replace("\\PowerShell\\", "\\WindowsPowerShell\\"), file] : [file];
  return { shell, on: demoShellOn, additions: demoShellOn ? [] : files.map((file) => ({ file, line })) };
}

const setting = (
  key: string,
  type: string,
  value: unknown,
  description: string,
  extra: Partial<Setting> = {},
): Setting => ({ key, type, value, description, source: null, deprecated: false, ...extra });

const settings: Setting[] = [
  setting("jobs", "number", 8, "How many jobs to run concurrently such as tool installs.", {
    source: GLOBAL_CONFIG,
  }),
  setting("experimental", "boolean", false, "Enable experimental features, which may change or be removed in any release."),
  setting("auto_install", "boolean", true, "Install missing tools automatically when running commands like `mise exec` or `mise run`."),
  setting("not_found_auto_install", "boolean", true, "Install a missing tool when its command isn't found in an activated shell."),
  setting("http_timeout", "number", "30s", "Timeout for connecting or waiting between reads during HTTP requests."),
  setting("offline", "boolean", false, "Block every HTTP request, so mise uses only installed tools and cached data."),
  setting("status.missing_tools", "string", "if_other_versions_installed", "When to warn that tools requested by config are not installed."),
  setting("idiomatic_version_file_enable_tools", "array", [], "Tools whose idiomatic version files (like .nvmrc) mise reads."),
  setting("trusted_config_paths", "array", [], "Config paths mise trusts without asking."),
  setting("disable_tools", "array", [], "Tools mise ignores even when a config asks for them."),
  setting("always_keep_download", "boolean", false, "Keep downloaded archives and sources after installing, for debugging.", {
    deprecated: true,
  }),
  setting("node.corepack", "boolean", false, "Enable corepack after installing Node.js, so pnpm and yarn match the project."),
  setting("node.compile", "boolean | string", false, "Build Node.js from source instead of downloading a prebuilt binary."),
  setting("python.uv_venv_auto", "boolean | string", false, "Create and activate a uv virtual environment for projects that have a uv.lock."),
  setting("python.default_packages_file", "string", "~/.default-python-packages", "Packages to install with every new Python version."),
  setting("go.default_packages_file", "string", "~/.default-go-packages", "Packages to install with every new Go version."),
  setting("github.credential_command", "string", "", "Command that prints a GitHub token on stdout."),
  setting("github.use_git_credentials", "boolean", false, "Get GitHub tokens from your Git credential helpers with `git credential fill`."),
  setting("github.gh_cli_tokens", "boolean", true, "Read GitHub tokens that the gh CLI stores in its `hosts.yml` file."),
  setting("github.github_attestations", "boolean", true, "Verify GitHub artifact attestations for github backend tools."),
  setting("status.show_tools", "boolean", false, "Show which tools are active when you change directories."),
  setting("self_update.auto", "boolean", false, "Update mise itself automatically in the background."),
  setting("tool_update.global_auto", "boolean", false, "Upgrade global tools automatically in the background."),
];

let cacheBytes = 412_000_000;

/** `mise bootstrap status`, as the demo machine has it. */
const machineSections = [
  {
    id: "packages",
    items: [
      { name: "brew:git", state: "installed", detail: "2.51.0" },
      { name: "brew:wget", state: "missing", detail: "latest" },
    ],
  },
  {
    id: "dotfiles",
    items: [
      { name: "~/.gitconfig", state: "applied", detail: "symlink" },
      { name: "~/.zshrc", state: "missing", detail: "symlink" },
    ],
  },
  { id: "repos", items: [{ name: "~/code/dotfiles", state: "missing", detail: "github.com/demo/dotfiles" }] },
  { id: "macos_defaults", items: [{ name: "com.apple.dock autohide", state: "applied", detail: "true" }] },
];
const folder = (path: string, name: string | null, more: Partial<ConfigFolder> = {}): ConfigFolder => ({
  path,
  source: path.replace("~/", "~/.dotfiles/"),
  name,
  linked: false,
  mayHoldSignIns: false,
  ownRepository: false,
  blocked: null,
  ...more,
});
/** What `mise dotfiles add` could take over. */
let configFolders: ConfigFolder[] = [
  folder("~/.tmux.conf", null, { linked: true }),
  folder("~/.zprofile", null, { linked: true }),
  folder("~/.config/gh", "GitHub CLI", { mayHoldSignIns: true }),
  folder("~/.config/ghostty", "Ghostty"),
  folder("~/.config/nvim", "Neovim", { ownRepository: true }),
  folder("~/.config/starship.toml", "Starship"),
  folder("~/.config/zed", "Zed", { blocked: "copyExists" }),
  folder("~/.config/op", null, { mayHoldSignIns: true }),
  folder("~/.config/raycast", null),
];
const dotHistory = { enabled: true, trackedFiles: 12, checkpoints: 4, latest: null, unsaved: true as unknown, pendingOperations: 0 };
let dotOrigin: string | null = null;
const packageStates: Record<string, string> = { "brew:git": "installed", "brew:wget": "missing" };
/** macOS preferences: what powermise's file manages, and what "macOS" has. */
const macManaged = new Map<string, boolean | number | string>([["com.apple.dock tilesize", 36]]);
const macCurrent = new Map<string, string>([
  ["com.apple.dock tilesize", "48"],
  ["com.apple.dock autohide", "0"],
  ["com.apple.finder AppleShowAllFiles", "0"],
]);
const asDefaultsRead = (value: boolean | number | string) =>
  typeof value === "boolean" ? (value ? "1" : "0") : String(value);
const customAliases: Record<string, Record<string, string>> = {};
const BUILTIN_ALIASES: Record<string, Record<string, string>> = {
  node: { lts: "24", "lts-iron": "20", "lts-jod": "22" },
  java: { lts: "25" },
};
const checkpoints = [
  { id: 4, createdAt: "2026-10-14T21:02:00-07:00", trigger: "save", summary: "edited ~/.zshrc", machine: "studio", changed: ["~/.zshrc"] },
  { id: 3, createdAt: "2026-10-13T09:15:00-07:00", trigger: "edit", summary: "edited ~/.gitconfig", machine: "laptop", changed: ["~/.gitconfig"] },
  { id: 2, createdAt: "2026-10-10T18:40:00-07:00", trigger: "baseline", summary: "tracked ~/.zshrc", machine: "studio", changed: [] },
];
const trusted = ["/Users/demo/code/web-app", "/Users/demo/code/old-prototype"];

/** mise's defaults, for `settings unset`. */
const defaults = new Map(settings.map((entry) => [entry.key, entry.source ? defaultFor(entry) : entry.value]));
function defaultFor(entry: Setting): unknown {
  return entry.key === "jobs" ? 8 : entry.value;
}

/** How mise stores `mise settings set <key> <text>` for a setting's type. */
function parseSettingValue(entry: Setting, text: string): unknown {
  if (entry.type === "array") return text ? text.split(",").map((item) => item.trim()).filter(Boolean) : [];
  if (text === "true" || text === "false") return text === "true";
  if (entry.type === "number" && /^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  return text;
}

const version = (number: string, path: string) => ({ version: number, path, inMise: false });
const imports: DetectedImport[] = [
  {
    source: "nvm",
    tool: "node",
    versions: [version("18.20.4", "/Users/demo/.nvm/versions/node/v18.20.4"), version("20.11.1", "/Users/demo/.nvm/versions/node/v20.11.1")],
    defaultVersion: "20.11.1",
  },
  {
    source: "pyenv",
    tool: "python",
    versions: [version("3.11.9", "/Users/demo/.pyenv/versions/3.11.9")],
    defaultVersion: "3.11.9",
  },
  {
    source: "rbenv",
    tool: "ruby",
    versions: [version("3.3.5", "/Users/demo/.rbenv/versions/3.3.5")],
    defaultVersion: "3.3.5",
  },
];

/** The demo's `importVersions`: marks the versions as in mise. */
export function demoImport(source: string, tool: string): DetectedImport | undefined {
  const entry = imports.find((item) => item.source === source && item.tool === tool);
  entry?.versions.forEach((item) => (item.inMise = true));
  return entry;
}

const shellConflicts: ShellConflict[] = [
  { file: "/Users/demo/.zshrc", line: 12, text: '[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"', manager: "nvm" },
];

const installedPrograms: InstalledProgram[] = [
  { name: "flyctl", path: "/Users/demo/.fly/bin/flyctl", foundIn: "Fly’s installer", package: null, removeCommand: null },
  { name: "stripe", path: "/opt/homebrew/bin/stripe", foundIn: "Homebrew", package: "stripe", removeCommand: "brew uninstall stripe" },
  { name: "gh", path: "/opt/homebrew/bin/gh", foundIn: "Homebrew", package: "gh", removeCommand: "brew uninstall gh" },
  { name: "delta", path: "/opt/homebrew/bin/delta", foundIn: "Homebrew", package: "git-delta", removeCommand: "brew uninstall git-delta" },
  { name: "terraform", path: "/opt/homebrew/bin/terraform", foundIn: "Homebrew", package: "terraform", removeCommand: "brew uninstall terraform" },
  { name: "supabase", path: "/Users/demo/go/bin/supabase", foundIn: "go install", package: null, removeCommand: null },
];

const importScan: ImportScan = {
  homebrew: {
    formulas: [
      { name: "gh", version: "2.80.0" },
      { name: "coreutils", version: "9.7" },
      { name: "wget", version: "1.25.0" },
      { name: "mongodb/brew/mongodb-community", version: "8.0.4" },
    ],
    casks: [
      { name: "ghostty", version: "1.3.1" },
      { name: "raycast", version: "1.104.0" },
      { name: "font-jetbrains-mono-nerd-font", version: "3.4.0" },
    ],
  },
  brewfiles: [
    {
      path: "/Users/demo/Brewfile",
      taps: ["mongodb/brew"],
      formulas: ["gh", "coreutils", "wget", "mongodb-community", "tmux"],
      casks: ["ghostty", "raycast", "font-jetbrains-mono-nerd-font", "obsidian"],
      mas: [["Magnet", "441258766"]],
      skipped: [],
    },
  ],
  masApps: [{ id: "441258766", name: "Magnet", version: "3.0.7" }],
  defaultPackages: [{ backend: "npm", name: "typescript", version: null, file: "/Users/demo/.default-npm-packages" }],
  importedPackages: [],
  homebrewFormulas: true,
  windowsPackages: [
    { manager: "winget", name: "Microsoft.VisualStudioCode", version: "1.105.0", foundIn: "winget" },
    { manager: "winget", name: "GitHub.cli", version: "2.80.0", foundIn: "winget" },
    { manager: "winget", name: "Git.Git", version: "2.51.0", foundIn: "winget" },
    { manager: "winget", name: "Microsoft.VCRedist.2015+.x64", version: "14.44.35211.0", foundIn: "winget" },
    { manager: "scoop", name: "ripgrep", version: "14.1.1", foundIn: "Scoop" },
    { manager: "scoop", name: "extras/obsidian", version: "1.9.14", foundIn: "Scoop" },
    { manager: "choco", name: "7zip", version: "25.1.0", foundIn: "Chocolatey" },
    { manager: "choco", name: "jq", version: "1.8.1", foundIn: "Chocolatey" },
  ],
};

/** Developer basics on the demo computer, by the platform it's previewed as.
 *  Windows starts with PowerShell's default script policy, which most
 *  Windows computers have. */
let powershellAllowed = false;
function systemChecks(): SystemCheck[] {
  const platform = currentPlatform();
  if (platform === "darwin") {
    if (!basics)
      return [{ id: "command-line-tools", title: "Apple’s Command Line Tools", ok: false, detail: "git, clang, and make come with them.", fix: { label: "Install…", command: "xcode-select --install", terminal: false } }];
    return [{ id: "command-line-tools", title: "Apple’s Command Line Tools", ok: true, detail: "git, clang, and make are installed.", fix: null }];
  }
  if (platform === "linux") {
    if (!basics)
      return [{ id: "build-tools", title: "Build tools", ok: false, detail: "Missing a C compiler and make.", fix: { label: "Install in Terminal…", command: "mise bootstrap packages apply --yes --update apt:build-essential", terminal: true } }];
    return [{ id: "build-tools", title: "Build tools", ok: true, detail: "A C compiler, make, git, and curl are installed.", fix: null }];
  }
  return [
    basics
      ? { id: "git", title: "Git for Windows", ok: true, detail: "git is installed.", fix: null }
      : { id: "git", title: "Git for Windows", ok: false, detail: "Agent plugins, skills, and tools that install from Git repositories need git.", fix: { label: "Install", command: "mise bootstrap packages apply --yes winget:Git.Git", terminal: false } },
    powershellAllowed
      ? { id: "powershell-policy", title: "PowerShell script policy", ok: true, detail: "PowerShell runs $PROFILE, where the line that turns mise on goes.", fix: null }
      : {
          id: "powershell-policy",
          title: "PowerShell script policy",
          ok: false,
          detail: "Windows PowerShell won’t run $PROFILE (its script policy is Restricted), so the line that turns mise on is skipped. RemoteSigned for your account runs your own scripts and signed downloaded ones.",
          fix: { label: "Allow Profile Scripts", command: POWERSHELL_FIX, terminal: false },
        },
  ];
}
const POWERSHELL_FIX = 'powershell -NoProfile -Command "Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force"';

/** Tools macOS ships old versions of, on the demo Mac. */
const newerTools: NewerTool[] = [
  { id: "git", title: "git", note: "Apple’s build, from the Command Line Tools", kind: "homebrew", systemVersion: "2.39.5", newerVersion: "2.51.0", usingNewer: false },
  { id: "bash", title: "bash", note: "From 2007; your login shell doesn’t change", kind: "homebrew", systemVersion: "3.2.57", newerVersion: "5.3.3", usingNewer: true },
  { id: "make", title: "make", note: "Some build scripts need a newer one", kind: "homebrew", systemVersion: "3.81", newerVersion: "4.4.1", usingNewer: false },
  { id: "curl", title: "curl", note: "Homebrew keeps it off your PATH; mise puts it there", kind: "homebrew", systemVersion: "8.7.1", newerVersion: "8.16.0", usingNewer: false },
  { id: "ruby", title: "ruby", note: "A mise tool, like Node and Python", kind: "mise", systemVersion: "2.6.10", newerVersion: "3.4.7", usingNewer: false },
];
const systemFile = { packages: new Set<string>(["brew:bash"]), paths: ["/opt/homebrew/bin"] };
function systemFileWith(ids: string[]) {
  const packages = new Set([...systemFile.packages, ...ids.map((id) => `brew:${id}`)]);
  const paths = [...systemFile.paths];
  if (ids.includes("curl") && !paths.includes("/opt/homebrew/opt/curl/bin")) paths.unshift("/opt/homebrew/opt/curl/bin");
  return { packages, paths };
}
function systemFileContents(file: { packages: Set<string>; paths: string[] }) {
  return [
    "# Written by powermise: newer versions of tools macOS ships (git, bash,",
    "# make, curl). mise installs the Homebrew packages below, and puts their",
    "# folders ahead of macOS's on your PATH in every shell where mise is turned",
    "# on. Delete this file to go back to macOS's versions (the packages stay",
    "# installed).",
    "",
    "[bootstrap.packages]",
    ...[...file.packages].sort().map((spec) => `"${spec}" = "latest"`),
    "",
    "[env]",
    `_.path = [${file.paths.map((path) => `"${path}"`).join(", ")}]`,
    "",
  ].join("\n");
}
const SYSTEM_FILE = "/Users/demo/.config/mise/conf.d/powermise-system.toml";

/** Whether the demo machine already has a package (Homebrew or App Store). */
export function demoInstalledPackage(spec: string): boolean {
  const name = spec.slice(spec.indexOf(":") + 1);
  if (spec.startsWith("brew:")) return importScan.homebrew.formulas.some((item) => item.name === name);
  if (spec.startsWith("brew-cask:")) return importScan.homebrew.casks.some((item) => item.name === name);
  if (spec.startsWith("mas:")) return importScan.masApps.some((app) => app.id === name);
  for (const manager of ["winget", "scoop"] as const) {
    if (spec.startsWith(`${manager}:`)) {
      return importScan.windowsPackages.some((pkg) => pkg.manager === manager && pkg.name === name);
    }
  }
  return false;
}

/** Puts a Homebrew or App Store package on the demo machine. */
export function demoInstallPackage(spec: string): void {
  if (demoInstalledPackage(spec)) return;
  const name = spec.slice(spec.indexOf(":") + 1);
  if (spec.startsWith("brew:")) importScan.homebrew.formulas.push({ name, version: "latest" });
  if (spec.startsWith("brew-cask:")) importScan.homebrew.casks.push({ name, version: "latest" });
}

/** Homebrew updates on the demo machine. */
const packageUpdates: PackageUpdate[] = [
  { owner: "homebrew", kind: "formula", name: "gh", title: null, current: "2.80.0", latest: "2.82.1", pinned: false, needsTerminal: false },
  { owner: "homebrew", kind: "formula", name: "mongodb/brew/mongodb-community", title: null, current: "8.0.4", latest: "8.2.1", pinned: true, needsTerminal: false },
  { owner: "homebrew", kind: "cask", name: "raycast", title: "Raycast", current: "1.104.0", latest: "1.104.5", pinned: false, needsTerminal: false },
  { owner: "mise", kind: "cask", name: "ghostty", title: null, current: "1.3.1", latest: "1.4.0", pinned: false, needsTerminal: false },
  { owner: "homebrew", kind: "cask", name: "font-jetbrains-mono-nerd-font", title: "JetBrainsMono Nerd Font", current: "3.4.0", latest: "3.5.1", pinned: false, needsTerminal: false },
  { owner: "homebrew", kind: "cask", name: "font-hack-nerd-font", title: "Hack Nerd Font", current: "3.4.0", latest: "3.5.1", pinned: false, needsTerminal: false },
  { owner: "homebrew", kind: "cask", name: "tailscale-app", title: "Tailscale", current: "1.88.1", latest: "1.90.2", pinned: false, needsTerminal: true },
];
// Linux has Homebrew's formulas, but no casks; Windows has neither.
const demoPackageUpdates = () =>
  flags.has("allset") || currentPlatform() === "win32"
    ? []
    : packageUpdates.filter((entry) => entry.kind === "formula" || currentPlatform() === "darwin");

export function describePackageUpgrades(packages: PackageRef[]): string[] {
  const names = (owner: PackageRef["owner"], kind: PackageRef["kind"]) =>
    packages.filter((entry) => entry.owner === owner && entry.kind === kind).map((entry) => entry.name).sort();
  const line = (command: string, list: string[]) => (list.length ? [`${command} ${list.join(" ")}`] : []);
  return [
    ...line("brew upgrade --formula", names("homebrew", "formula")),
    ...line("brew upgrade --cask", names("homebrew", "cask")),
    ...line("mise bootstrap packages upgrade --yes", [
      ...names("mise", "formula").map((name) => `brew:${name}`),
      ...names("mise", "cask").map((name) => `brew-cask:${name}`),
    ]),
  ];
}

export function performPackageUpgrades(packages: PackageRef[]): string[] {
  return packages.flatMap(({ owner, kind, name }) => {
    const index = packageUpdates.findIndex((entry) => entry.owner === owner && entry.kind === kind && entry.name === name);
    if (index < 0) return [];
    const [entry] = packageUpdates.splice(index, 1);
    return [`==> Upgrading ${name}`, `  ${entry.current} -> ${entry.latest}`];
  });
}

/** What the demo's import file holds. */
const imported = { tools: new Map<string, string>(), packages: new Set<string>() };

function importedContents(tools: [string, string][], packages: string[]): string {
  const allTools = new Map(imported.tools);
  for (const [tool, version] of tools) allTools.set(tool, version);
  const allPackages = new Set([...imported.packages, ...packages]);
  const quote = (key: string) => (/^[A-Za-z0-9_-]+$/.test(key) ? key : `"${key}"`);
  return [
    "# Written by powermise's Import. Tools and packages you brought into mise",
    "# from other version managers, Homebrew, a Brewfile, and so on.",
    "",
    ...(allTools.size ? ["[tools]", ...[...allTools].sort().map(([tool, version]) => `${quote(tool)} = "${version}"`), ""] : []),
    ...(allPackages.size ? ["[bootstrap.packages]", ...[...allPackages].sort().map((spec) => `"${spec}" = "latest"`), ""] : []),
  ].join("\n");
}

const globalPackages: GlobalPackage[] = [
  { backend: "npm", name: "prettier", version: "3.3.3", foundIn: "npm, in nvm’s Node 20.11.1" },
  { backend: "npm", name: "typescript", version: "5.6.2", foundIn: "npm, in nvm’s Node 20.11.1" },
  { backend: "pipx", name: "black", version: "24.8.0", foundIn: "pipx" },
  { backend: "gem", name: "rubocop", version: "1.66.1", foundIn: "gem, in rbenv’s Ruby 3.3.5" },
];

const installers = (): InstallerOption[] =>
  currentPlatform() === "win32"
    ? [
        { id: "winget", label: "winget", command: "winget install --id jdx.mise --exact --source winget --accept-source-agreements --accept-package-agreements" },
        { id: "scoop", label: "Scoop", command: "scoop install mise" },
      ]
    : [
        { id: "script", label: "mise’s installer", command: "curl -fsSL https://mise.run | sh" },
        { id: "homebrew", label: "Homebrew", command: "brew install mise" },
      ];

function githubStatus(): GithubStatus {
  const credentialCommand = String(settings.find((entry) => entry.key === "github.credential_command")?.value ?? "");
  const useGitCredentials = settings.find((entry) => entry.key === "github.use_git_credentials")?.value === true;
  const signedIn = credentialCommand === "gh auth token" || useGitCredentials;
  return {
    token: {
      host: "github.com",
      token: signedIn ? "gho_…k2Qa" : null,
      source: signedIn ? (credentialCommand ? "github.credential_command" : "git credential fill") : null,
    },
    ghSignedIn: !flags.has("allset"),
    credentialCommand,
    useGitCredentials,
  };
}

const SYNC: Record<string, string> = {
  nvm: "node --nvm",
  nodenv: "node --nodenv",
  "node-brew": "node --brew",
  pyenv: "python --pyenv",
  uv: "python --uv",
  "ruby-brew": "ruby --brew",
};

export function describeMachineAction(action: MiseAction): string | null {
  switch (action.kind) {
    case "setSetting":
      return `mise settings set ${action.key} ${/\s/.test(action.value) ? `'${action.value}'` : action.value}`;
    case "unsetSetting":
      return `mise settings unset ${action.key}`;
    case "importVersions": {
      const entry = imports.find((item) => item.source === action.source && item.tool === action.tool);
      const steps = SYNC[action.source]
        ? [`mise sync ${SYNC[action.source]}`]
        : (entry?.versions ?? []).filter((item) => !item.inMise).map((item) => `mise link ${action.tool}@${item.version} ${item.path}`);
      if (action.makeDefault && entry?.defaultVersion) steps.push(`mise use -g ${action.tool}@${entry.defaultVersion}`);
      return steps.join(" && ");
    }
    case "installMise":
      return installers().find((entry) => entry.id === action.installer)?.command ?? "brew install mise";
    case "untrust":
      return `mise untrust ${action.path}`;
    case "cachePrune":
      return "mise cache prune --yes";
    case "cacheClear":
      return "mise cache clear --yes";
    case "reshim":
      return "mise reshim";
    case "link":
      return `mise link ${action.tool}@${action.version} ${action.path}`;
    case "addSetting":
      return `mise settings add ${action.key} ${action.value}`;
    case "bootstrapPreview":
      return `mise bootstrap --dry-run${action.only ? ` --only ${action.only}` : ""}`;
    case "bootstrapApply":
      return `mise bootstrap --yes${action.only ? ` --only ${action.only}` : ""}`;
    case "dotfilesAdd":
      return `mise dotfiles add --mode symlink ${action.paths.map((path) => `'${path}'`).join(" ")}`;
    case "dotfilesSave":
      return "mise dotfiles save";
    case "dotfilesSync":
      return "mise dotfiles sync";
    case "dotfilesOriginSet":
      return `mise dotfiles origin set ${action.url}`;
    case "dotfilesRollback":
      return `mise dotfiles rollback --to ${action.checkpoint} --all ${action.dryRun ? "--dry-run" : "--yes"}`;
    case "dotfilesUndo":
      return "mise dotfiles undo --yes";
    case "usePackage":
      return `mise bootstrap packages use -g --yes ${action.spec}`;
    case "systemFix":
      return systemChecks().find((check) => check.id === action.id)?.fix?.command ?? POWERSHELL_FIX;
    case "useNewerTools":
      return [
        ...(action.ids.length ? [`mise bootstrap packages apply --yes ${action.ids.map((id) => `brew:${id}`).join(" ")}`] : []),
        ...(action.ruby ? ["mise use -g ruby@latest"] : []),
      ].join(" && ");
    case "relaunchApp":
      return `killall ${action.app.includes(" ") ? `'${action.app}'` : action.app}`;
    case "setToolAlias":
      return `mise tool-alias set ${action.tool} ${action.alias} ${action.version}`;
    case "unsetToolAlias":
      return `mise tool-alias unset ${action.tool} ${action.alias}`;
    default:
      return null;
  }
}

/** Applies a machine action to the demo state; null when it isn't one. */
export function performMachineAction(action: MiseAction): string[] | null {
  switch (action.kind) {
    case "setSetting": {
      const entry = settings.find((candidate) => candidate.key === action.key);
      if (entry) {
        entry.value = parseSettingValue(entry, action.value);
        entry.source = GLOBAL_CONFIG;
      }
      return [];
    }
    case "unsetSetting": {
      const entry = settings.find((candidate) => candidate.key === action.key);
      if (entry) {
        entry.value = defaults.get(entry.key);
        entry.source = null;
      }
      return [];
    }
    case "untrust": {
      const index = trusted.indexOf(action.path);
      if (index >= 0) trusted.splice(index, 1);
      return [`mise untrusted ${action.path.replace("/Users/demo", "~")}`];
    }
    case "cachePrune": {
      const freed = Math.round(cacheBytes * 0.6);
      cacheBytes -= freed;
      return [`mise cache pruned 214 files, ${Math.round(freed / 1_000_000)} MB`];
    }
    case "cacheClear":
      cacheBytes = 0;
      return ["mise cache cleared"];
    case "reshim":
      return [];
    case "link":
      return [`mise linked ${action.tool}@${action.version} → ${action.path}`];
    case "bootstrapPreview": {
      const parts = action.only ? machineSections.filter((section) => section.id === action.only) : machineSections;
      return parts.flatMap((section) => [
        `mise bootstrap: ${section.id}`,
        ...section.items.filter((item) => item.state === "missing").map((item) => `would apply ${item.name}`),
      ]);
    }
    case "relaunchApp":
      return [];
    case "systemFix":
      if (action.id === "powershell-policy") powershellAllowed = true;
      // Apple's installer finishes on its own, a little later.
      else setTimeout(() => (basics = true), action.id === "git" ? 0 : 6000);
      return action.id === "command-line-tools" ? ["xcode-select: note: install requested for command line developer tools"] : [];
    case "useNewerTools":
      for (const tool of newerTools) if (action.ids.includes(tool.id)) tool.usingNewer = true;
      return action.ids.map((id) => `==> Pouring ${id}`);
    case "usePackage":
      packageStates[action.spec] = "installed";
      return [`mise ${MISE_CONFIG_PRETTY}: added ${action.spec}`, `==> Pouring ${action.spec.split(":")[1]}`, "mise bootstrap: system packages ✓"];
    case "bootstrapApply": {
      const lines: string[] = [];
      if (!action.only || action.only === "macos-defaults") {
        lines.push("mise bootstrap: system defaults");
        for (const [key, value] of macManaged) {
          if (macCurrent.get(key) === asDefaultsRead(value)) continue;
          macCurrent.set(key, asDefaultsRead(value));
          const [domain, name] = key.split(" ");
          lines.push(`defaults write ${domain} ${name} -${typeof value === "boolean" ? "bool" : typeof value === "number" ? (Number.isInteger(value) ? "int" : "float") : "string"} ${value}`);
        }
        if (action.only) return lines;
      }
      for (const section of machineSections.filter((entry) => !action.only || entry.id === action.only)) {
        lines.push(`mise bootstrap: ${section.id}`);
        for (const item of section.items.filter((entry) => entry.state === "missing")) {
          item.state = section.id === "packages" ? "installed" : "applied";
          lines.push(`mise ${section.id}: applied ${item.name}`);
        }
      }
      return lines;
    }
    case "dotfilesAdd": {
      const added = configFolders.filter((entry) => action.paths.includes(entry.path));
      configFolders = configFolders.filter((entry) => !added.includes(entry));
      machineSections
        .find((section) => section.id === "dotfiles")
        ?.items.push(...added.map((entry) => ({ name: entry.path, state: "applied", detail: "symlink" })));
      const moved = added.filter((entry) => !entry.linked);
      return [
        ...moved.map((entry) => `mise dotfiles: moved ${entry.path} to ${entry.source}`),
        ...added.map((entry) => `mise dotfiles: added ${entry.path} to ${MISE_CONFIG_PRETTY}`),
        ...(moved.length
          ? moved.map((entry) => `mise files: created symlink ${entry.path} -> ${entry.source}`)
          : ["mise files: all files are applied"]),
      ];
    }
    case "dotfilesSave":
      dotHistory.checkpoints += 1;
      dotHistory.unsaved = null;
      return ["mise history: saved checkpoint 5 (12 files)"];
    case "dotfilesSync":
      return ["mise history: pushed 1 checkpoint", "mise history: nothing to fetch"];
    case "dotfilesRollback":
      return action.dryRun
        ? ["~/.zshrc  write  a file 8395334  a file 8538864", "history: dry run; nothing was changed"]
        : ["mise history: saved checkpoint 5 before rolling back", `mise history: restored checkpoint ${action.checkpoint}`];
    case "dotfilesUndo":
      return ["mise history: undid the latest operation"];
    case "setToolAlias":
      customAliases[action.tool] = { ...customAliases[action.tool], [action.alias]: action.version };
      return [];
    case "unsetToolAlias":
      delete customAliases[action.tool]?.[action.alias];
      return [];
    case "dotfilesOriginSet":
      dotOrigin = action.url;
      return [`mise history: origin set to ${action.url}`];
    case "addSetting": {
      const entry = settings.find((candidate) => candidate.key === action.key);
      if (entry && Array.isArray(entry.value)) {
        entry.value = [...entry.value, action.value];
        entry.source = GLOBAL_CONFIG;
      }
      if (action.key === "idiomatic_version_file_enable_tools") enableIdiomatic(action.value);
      return [];
    }
    case "installMise":
      demoHasMise = true;
      if (action.installer === "script")
        return ["mise: installing mise...", "mise: installed successfully to /Users/demo/.local/bin/mise"];
      if (action.installer !== "homebrew") return ["Found mise-en-place [jdx.mise]", "Successfully installed"];
      return [
        "==> Downloading https://ghcr.io/v2/homebrew/core/mise/manifests/2026.12.16",
        "==> Pouring mise--2026.12.16.arm64_sequoia.bottle.tar.gz",
        "🍺  /opt/homebrew/Cellar/mise/2026.12.16: 12 files, 48.2MB",
      ];
    default:
      return null;
  }
}

export const NOT_A_MACHINE_COMMAND = Symbol("not a machine command");

export function demoMachine(command: string, args: Record<string, unknown> = {}): unknown {
  switch (command) {
    case "settings":
      return settings.map((entry) => ({ ...entry }));
    case "github_status":
      return githubStatus();
    case "detect_imports":
      if (flags.has("allset")) return [];
      return imports.map((entry) => ({ ...entry, versions: entry.versions.map((item) => ({ ...item })) }));
    case "app_version":
      return "0.1.0";
    case "check_app_update":
      return null;
    case "install_app_update":
      return undefined;
    case "newer_tools":
      return newerTools.map((tool) => ({ ...tool }));
    case "newer_tools_preview":
      return { path: SYSTEM_FILE, contents: systemFileContents(systemFileWith(args.ids as string[])) };
    case "write_newer_tools": {
      const next = systemFileWith(args.ids as string[]);
      systemFile.packages = next.packages;
      systemFile.paths = next.paths;
      return SYSTEM_FILE;
    }
    case "system_checks":
      return systemChecks();
    case "system_fix_in_terminal":
      setTimeout(() => (basics = true), 6000);
      return undefined;
    case "apple_installer_open":
      return !basics;
    case "shell_setup":
      return shellSetup();
    case "turn_on_shell":
      if (flags.has("locked")) throw new Error(`permission denied: ${shellSetup().additions[0]?.file}`);
      demoShellOn = true;
      return shellSetup();
    case "shell_conflicts":
      return shellConflicts;
    case "global_packages":
      return globalPackages;
    case "installed_programs":
      return installedPrograms;
    case "import_scan":
      return { ...importScan, importedPackages: [...imported.packages] };
    case "read_brewfile":
    case "read_package_list":
      return null;
    case "import_file_preview": {
      const tools = (args.tools as [string, string][]) ?? [];
      const packages = (args.packages as string[]) ?? [];
      return {
        path: "/Users/demo/.config/mise/conf.d/powermise-imported.toml",
        contents: importedContents(tools, packages),
        change: { path: "/Users/demo/.config/mise/conf.d/powermise-imported.toml", kind: imported.tools.size || imported.packages.size ? "update" : "create", diff: "" },
      };
    }
    case "write_import": {
      for (const [tool, version] of (args.tools as [string, string][]) ?? []) imported.tools.set(tool, version);
      for (const spec of (args.packages as string[]) ?? []) imported.packages.add(spec);
      return "/Users/demo/.config/mise/conf.d/powermise-imported.toml";
    }
    case "mise_installers":
      return installers();
    case "open_url":
      return undefined;
    case "disk_usage":
      return {
        cacheDir: "/Users/demo/Library/Caches/mise",
        cacheBytes,
        installsDir: "/Users/demo/.local/share/mise/installs",
        installsBytes: 2_840_000_000,
      };
    case "trusted_folders":
      return {
        trusted: trusted.map((path) => ({ path, exists: !path.endsWith("old-prototype") })),
        ignored: [],
      };
    case "machine_status":
      return {
        sections: machineSections.map((section) => ({ ...section, items: section.items.map((item) => ({ ...item })) })),
        history: { ...dotHistory },
        origin: dotOrigin,
        supportsHistory: true,
        checkpoints: checkpoints.map((checkpoint) => ({ ...checkpoint })),
      };
    case "config_folders":
      // On Windows, files aren't offered, and Neovim keeps its config in AppData.
      return configFolders
        .filter((entry) => currentPlatform() !== "win32" || !/\.(conf|toml)$|profile$/.test(entry.path))
        .map((entry) =>
          currentPlatform() === "win32" && entry.name === "Neovim"
            ? { ...entry, path: "~/AppData/Local/nvim", source: "~/.dotfiles/AppData/Local/nvim" }
            : { ...entry },
        );
    case "resolve_dotfile_conflicts":
      return undefined;
    case "tool_aliases": {
      const tool = args.tool as string;
      return [
        ...Object.entries(BUILTIN_ALIASES[tool] ?? {}).map(([alias, version]) => ({ alias, version, custom: false })),
        ...Object.entries(customAliases[tool] ?? {}).map(([alias, version]) => ({ alias, version, custom: true })),
      ];
    }
    case "plugins":
      return [];
    case "package_updates":
      return { updates: [...demoPackageUpdates()], errors: [] };
    case "upgrade_package_in_terminal":
      performPackageUpgrades([args.package as PackageRef]);
      return undefined;
    case "package_states":
      return { ...packageStates };
    case "use_package_in_terminal":
      return undefined;
    case "macos_settings": {
      const keys = args.keys as { domain: string; key: string }[];
      return {
        managed: [...macManaged].map(([key, value]) => {
          const [domain, name] = key.split(" ");
          return { domain, key: name, value };
        }),
        current: keys.map((entry) => macCurrent.get(`${entry.domain} ${entry.key}`) ?? null),
        fragmentPath: "/Users/demo/.config/mise/conf.d/powermise-macos.toml",
      };
    }
    case "set_macos_default": {
      const key = `${args.domain} ${args.key}`;
      if (args.value === null) macManaged.delete(key);
      else macManaged.set(key, args.value as boolean | number | string);
      return [...macManaged].map(([entry, value]) => {
        const [domain, name] = entry.split(" ");
        return { domain, key: name, value };
      });
    }
    case "pick_folder":
      return "/Users/demo/src/node-v24.11.0";
    default:
      return NOT_A_MACHINE_COMMAND;
  }
}
