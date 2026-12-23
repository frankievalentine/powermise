import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, FileUp, Loader2, ScanSearch } from "lucide-react";
import {
  api,
  type Brewfile,
  type ImportFile,
  type ImportSource,
  type MiseAction,
  type Platform,
  type RegistryEntry,
  type WindowsPackage,
} from "../../api";
import type { AppContext } from "../../App";
import { useAsync } from "../../hooks";
import { isGlobalPath, prettyPath } from "../../mise";
import {
  BREW_RENAMES,
  RUNTIMES,
  SOURCE_LABEL,
  ShellConflictRows,
  importTodo,
  packageTool,
  pendingImports,
  programTools,
  toolLabel,
} from "../../components/machine";
import { Sheet } from "../../components/Sheet";
import { Checkbox, CommandBlock, Section } from "../../components/ui";

/** What an import row becomes in mise. */
type Becomes =
  | {
      kind: "versions";
      source: ImportSource;
      tool: string;
      links: number;
      /** The manager's default, when it isn't mise's already. */
      defaultVersion: string | null;
      /** mise's default now, if it has one. */
      current: string | null;
      wouldDowngrade: boolean;
    }
  | { kind: "tool"; tool: string; version: string }
  | { kind: "package"; spec: string }
  /** Shown so you know it was seen, but mise can't install it. */
  | { kind: "unsupported"; reason: string };

interface ImportItem {
  key: string;
  group: string;
  title: string;
  detail: string;
  becomes: Becomes;
  /** Already on this computer: importing only records it in mise's config. */
  installed: boolean;
  /** Checked to start. */
  suggested: boolean;
}

const groups = (platform: Platform) => [
  { id: "versions", title: "Version managers", note: "Versions mise can use where they are, without downloading them again." },
  { id: "packages", title: "Command-line packages", note: "From npm -g, pipx, uv, cargo, gem, or default-package files. As mise tools, they stay put when you switch Node, Python, or Ruby versions." },
  {
    id: "windows",
    title: "winget and Scoop",
    note: "Apps and tools mise can install and keep track of itself, through winget and Scoop — so a new PC gets the same ones. What's already installed stays as it is.",
  },
  {
    id: "choco",
    title: "Chocolatey",
    note: "mise can't install Chocolatey packages. Those mise has as its own tools can come over; for the rest, keep Chocolatey or look for them in winget.",
  },
  {
    id: "homebrew",
    title: "Homebrew",
    note:
      platform === "darwin"
        ? "Formulas and apps mise can install and keep track of itself — no Homebrew needed on your next Mac. What Homebrew already installed stays as it is."
        : "Formulas and fonts mise can install and keep track of itself. Mac apps in a Brewfile are left out — they only install on macOS.",
  },
  { id: "appstore", title: "Mac App Store", note: "Installed with mas, signed in to your Apple account. Paid apps must already be yours." },
  {
    id: "other",
    title: "Installed another way",
    note:
      platform === "win32"
        ? "From an install script, go install, and so on — mise has them too."
        : "From an install script, go install, and so on — mise has them too.",
  },
];

/** winget ids for tools mise has itself (a winget id is `Publisher.Name`). */
const WINGET_TOOLS: Record<string, string> = {
  "GitHub.cli": "gh",
  "BurntSushi.ripgrep.MSVC": "ripgrep",
  "BurntSushi.ripgrep.GNU": "ripgrep",
  "sharkdp.fd": "fd",
  "sharkdp.bat": "bat",
  "junegunn.fzf": "fzf",
  "jqlang.jq": "jq",
  "MikeFarah.yq": "yq",
  "Hashicorp.Terraform": "terraform",
  "Kubernetes.kubectl": "kubectl",
  "Helm.Helm": "helm",
  "Stripe.StripeCli": "stripe",
  "Neovim.Neovim": "neovim",
  "dandavison.delta": "delta",
  "ajeetdsouza.zoxide": "zoxide",
  "eza-community.eza": "eza",
  "Starship.Starship": "starship",
  "Casey.Just": "just",
  "astral-sh.uv": "uv",
  "JesseDuffield.lazygit": "lazygit",
  "Fly-io.flyctl": "flyctl",
  "Task.Task": "task",
  "Amazon.AWSCLI": "aws-cli",
  "Google.CloudSDK": "gcloud",
  "Microsoft.AzureCLI": "azure-cli",
};

/** Windows packages powermise leaves alone: mise itself, the runtimes
 *  Bring Over and mise handle, and system libraries apps pull in. */
const WINDOWS_SKIP =
  /^(jdx\.mise|mise|Microsoft\.(VCRedist|VCLibs|DotNet|WindowsAppRuntime|UI\.Xaml|AppInstaller|WindowsTerminal|Edge|EdgeWebView2Runtime)|OpenJS\.NodeJS|Python\.Python|RubyInstallerTeam|GoLang\.Go|nodejs(-lts)?|python\d*|ruby|go|chocolatey|vcredist.*|dotnet.*|KB\d+)(\.|$)/i;

/** Homebrew formulas whose same-named mise tool is a different project. */
const SAME_NAME_DIFFERENT_TOOL = new Set(["coreutils"]);

const WINDOWS_MANAGER = { winget: "winget", scoop: "Scoop", choco: "Chocolatey" } as const;

const BECOMES_LABEL = (becomes: Becomes) =>
  becomes.kind === "unsupported"
    ? "Not in mise"
    : becomes.kind === "versions"
    ? becomes.links
      ? `Link ${becomes.links} ${becomes.links === 1 ? "version" : "versions"}`
      : "Set default"
    : becomes.kind === "tool"
      ? `mise tool · ${becomes.tool}`
      : becomes.spec.startsWith("brew-cask:font-")
        ? `Font · ${becomes.spec}`
        : becomes.spec.startsWith("brew-cask:")
        ? `Mac app · ${becomes.spec}`
        : becomes.spec.startsWith("mas:")
          ? `App Store · ${becomes.spec}`
          : becomes.spec.startsWith("winget:")
            ? `winget · ${becomes.spec.slice(7)}`
            : becomes.spec.startsWith("scoop:")
              ? `Scoop · ${becomes.spec.slice(6)}`
              : `Homebrew package · ${becomes.spec}`;

/** Bring over what you already have: one scan of every source, a review
 *  with mise's own dry run, and one file powermise owns
 *  (`conf.d/powermise-imported.toml`) for what you pick. */
export function ImportView({ context }: { context: AppContext }) {
  const { mise, run, navigate } = context;
  const imports = useAsync(() => api.detectImports(), [mise.revision]);
  const packages = useAsync(() => api.globalPackages(), [mise.revision]);
  const programs = useAsync(() => api.installedPrograms(), [mise.revision]);
  const scan = useAsync(() => api.importScan(), [mise.revision]);
  const conflicts = useAsync(() => api.shellConflicts(), [mise.revision]);
  const [extraBrewfiles, setExtraBrewfiles] = useState<Brewfile[]>([]);
  const [extraLists, setExtraLists] = useState<WindowsPackage[]>([]);
  const [picked, setPicked] = useState<Map<string, boolean>>(new Map());
  const [defaults, setDefaults] = useState<Map<string, boolean>>(new Map());
  const [review, setReview] = useState<(ImportFile & { command: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = !imports.data || !packages.data || !programs.data || !scan.data;

  const items = useMemo<ImportItem[]>(() => {
    if (loading) return [];
    const out: ImportItem[] = [];
    const seen = new Set<string>();
    const imported = new Set(scan.data?.importedPackages ?? []);
    const add = (item: ImportItem) => {
      const id = item.becomes.kind === "tool" ? `tool:${item.becomes.tool}` : item.key;
      if (seen.has(id) || (item.becomes.kind === "package" && imported.has(item.becomes.spec))) return;
      seen.add(id);
      out.push(item);
    };
    const inventory = mise.inventory ?? {};
    const registry = new Map<string, RegistryEntry>();
    for (const entry of mise.registry ?? []) {
      registry.set(entry.short, entry);
      for (const alias of entry.aliases) if (!registry.has(alias)) registry.set(alias, entry);
    }

    // 1. Version managers.
    for (const entry of pendingImports(context, imports.data ?? [])) {
      const { missing, current, offerDefault, wouldDowngrade } = importTodo(context, entry);
      add({
        key: `versions:${entry.source}:${entry.tool}`,
        group: "versions",
        title: `${toolLabel(entry.tool)} from ${SOURCE_LABEL[entry.source]}`,
        detail: entry.versions.map((version) => `${version.version}${version.version === entry.defaultVersion ? " (default)" : ""}`).join(", "),
        becomes: {
          kind: "versions",
          source: entry.source,
          tool: entry.tool,
          links: missing.length,
          defaultVersion: offerDefault ? entry.defaultVersion : null,
          current: current ?? null,
          wouldDowngrade,
        },
        installed: true,
        suggested: true,
      });
    }

    // 2. Packages: npm -g, pipx, uv, cargo, and default-package files.
    for (const pkg of [...(packages.data ?? []), ...(scan.data?.defaultPackages ?? []).map((pkg) => ({ ...pkg, foundIn: prettyPath(pkg.file) }))]) {
      const { tool, version } = packageTool(context, pkg);
      if (inventory[tool]) continue;
      add({
        key: `package:${pkg.backend}:${pkg.name}`,
        group: "packages",
        title: pkg.name,
        detail: `From ${pkg.foundIn}${pkg.version ? ` · ${pkg.version}` : ""}`,
        becomes: { kind: "tool", tool, version },
        installed: false,
        suggested: true,
      });
    }

    // 3. Homebrew: what's installed, and every Brewfile. There's no Homebrew
    // on Windows; on Linux mise installs formulas and font casks only (not
    // Mac apps); on an Intel Mac, casks but not formulas.
    const platform = context.env.hostTarget;
    const mac = platform === "darwin";
    const brewfiles = platform === "win32" ? [] : [...(scan.data?.brewfiles ?? []), ...extraBrewfiles];
    const formulasInstall = platform !== "win32" && (scan.data?.homebrewFormulas ?? true);
    const installedFormulas = new Map(
      (platform === "win32" ? [] : (scan.data?.homebrew.formulas ?? [])).map((item) => [item.name, item]),
    );
    const installedCasks = new Map(
      (platform === "win32" ? [] : (scan.data?.homebrew.casks ?? [])).map((item) => [item.name, item]),
    );
    // A Brewfile names a tapped formula without its tap; use the installed one's full name.
    const qualify = (name: string, installed: Map<string, unknown>) =>
      name.includes("/") ? name : ([...installed.keys()].find((full) => full.split("/").pop() === name) ?? name);
    const listed = new Set(brewfiles.flatMap((file) => [...file.formulas.map((name) => qualify(name, installedFormulas)), ...file.casks.map((name) => `cask:${qualify(name, installedCasks)}`)]));
    const formulaNames = [...new Set([...installedFormulas.keys(), ...brewfiles.flatMap((file) => file.formulas.map((name) => qualify(name, installedFormulas)))])];
    for (const name of formulaNames) {
      const short = name.split("/").pop()!.replace(/@[\d.]+$/, "");
      if (RUNTIMES.has(short) || /^python@|^node@|^ruby@|^go@/.test(name.split("/").pop()!)) continue;
      // Same name, different project: mise's `coreutils` is a Rust rewrite.
      const entry = SAME_NAME_DIFFERENT_TOOL.has(short) ? undefined : registry.get(BREW_RENAMES[short] ?? short);
      const installed = installedFormulas.has(name);
      const inFile = listed.has(name);
      if (entry) {
        if (inventory[entry.short]) continue;
        add({
          key: `brew:${name}`,
          group: "homebrew",
          title: name,
          detail: `${inFile ? "In your Brewfile" : "Installed with Homebrew"} · mise has it as ${entry.short}`,
          becomes: { kind: "tool", tool: entry.short, version: "latest" },
          installed: false,
          suggested: inFile,
        });
      } else if (formulasInstall) {
        add({
          key: `brew:${name}`,
          group: "homebrew",
          title: name,
          detail: inFile ? (installed ? "In your Brewfile · installed" : "In your Brewfile") : "Installed with Homebrew",
          becomes: { kind: "package", spec: `brew:${name}` },
          installed,
          suggested: inFile,
        });
      }
    }
    const caskNames = [...new Set([...installedCasks.keys(), ...brewfiles.flatMap((file) => file.casks.map((name) => qualify(name, installedCasks)))])];
    for (const name of caskNames) {
      if (!mac && !name.split("/").pop()!.startsWith("font-")) continue;
      const installed = installedCasks.has(name);
      const inFile = listed.has(`cask:${name}`);
      add({
        key: `cask:${name}`,
        group: "homebrew",
        title: name,
        detail: `${name.startsWith("font-") ? "Font" : "App"} · ${inFile ? (installed ? "In your Brewfile · installed" : "In your Brewfile") : "Installed with Homebrew"}`,
        becomes: { kind: "package", spec: `brew-cask:${name}` },
        installed,
        suggested: inFile,
      });
    }

    // 4. Mac App Store (macOS only).
    const masInstalled = new Map((scan.data?.masApps ?? []).map((app) => [app.id, app]));
    const masListed = new Map(brewfiles.flatMap((file) => file.mas.map(([name, id]) => [id, name] as const)));
    for (const id of mac ? new Set([...masInstalled.keys(), ...masListed.keys()]) : []) {
      const app = masInstalled.get(id);
      add({
        key: `mas:${id}`,
        group: "appstore",
        title: app?.name ?? masListed.get(id) ?? id,
        detail: masListed.has(id) ? (app ? "In your Brewfile · installed" : "In your Brewfile") : "Installed from the App Store",
        becomes: { kind: "package", spec: `mas:${id}` },
        installed: !!app,
        suggested: masListed.has(id),
      });
    }

    // 5. Windows: winget and Scoop packages mise installs itself, and
    // Chocolatey's (mise has no Chocolatey backend). Tools mise has in its
    // registry come over as mise tools instead.
    if (platform === "win32") {
      const live = scan.data?.windowsPackages ?? [];
      const id = (pkg: WindowsPackage) => `${pkg.manager}:${pkg.name.toLowerCase()}`;
      const installedHere = new Set(live.map(id));
      const fromFile = new Set(extraLists.map(id));
      for (const pkg of [...extraLists, ...live]) {
        const app = pkg.name.split("/").pop()!;
        if (WINDOWS_SKIP.test(app)) continue;
        const short = pkg.manager === "winget" ? WINGET_TOOLS[pkg.name] : app.toLowerCase();
        const entry = short ? registry.get(short) : undefined;
        const installed = installedHere.has(id(pkg));
        const inFile = fromFile.has(id(pkg));
        const where = inFile ? (installed ? `In ${pkg.foundIn} · installed` : `In ${pkg.foundIn}`) : `Installed with ${pkg.foundIn}`;
        const version = pkg.version ? ` · ${pkg.version}` : "";
        const group = pkg.manager === "choco" ? "choco" : "windows";
        if (entry) {
          if (inventory[entry.short]) continue;
          add({
            key: `${pkg.manager}:${pkg.name}`,
            group,
            title: pkg.name,
            detail: `${where}${version} · mise has it as ${entry.short}`,
            becomes: { kind: "tool", tool: entry.short, version: "latest" },
            installed: false,
            suggested: inFile,
          });
        } else if (pkg.manager === "choco") {
          add({
            key: `choco:${pkg.name}`,
            group,
            title: pkg.name,
            detail: `${where}${version}`,
            becomes: { kind: "unsupported", reason: "mise can't install Chocolatey packages" },
            installed,
            suggested: false,
          });
        } else {
          add({
            key: `${pkg.manager}:${pkg.name}`,
            group,
            title: pkg.name,
            detail: `${where}${version}`,
            becomes: { kind: "package", spec: `${pkg.manager}:${pkg.name}` },
            installed,
            suggested: inFile,
          });
        }
      }
    }

    // 6. Installed another way (Homebrew's and Windows managers' are above).
    const packageNames = new Set((packages.data ?? []).map((pkg) => pkg.name.replace(/^@[^/]+\//, "")));
    const others = (programs.data ?? []).filter((program) => !program.package);
    for (const row of programTools(context, others, packageNames)) {
      add({
        key: `program:${row.tool}`,
        group: "other",
        title: row.tool,
        detail: `From ${row.foundIn}${row.commands.length > 1 || row.commands[0] !== row.tool ? ` · ${row.commands.join(", ")}` : ""}`,
        becomes: { kind: "tool", tool: row.tool, version: "latest" },
        installed: false,
        suggested: false,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, imports.data, packages.data, programs.data, scan.data, extraBrewfiles, extraLists, mise.inventory, mise.registry, context.env.hostTarget]);

  const isPicked = (item: ImportItem) => item.becomes.kind !== "unsupported" && (picked.get(item.key) ?? item.suggested);
  const makesDefault = (item: ImportItem) =>
    item.becomes.kind === "versions" &&
    !!item.becomes.defaultVersion &&
    // With nothing to link, setting the default is all the row does.
    (item.becomes.links === 0 || (defaults.get(item.key) ?? !item.becomes.wouldDowngrade));
  const toggle = (key: string, value: boolean) =>
    setPicked((current) => new Map(current).set(key, value));
  const chosen = items.filter(isPicked);

  // What a run does, from the picks.
  const plan = useMemo(() => {
    const versions: [ImportSource, string, boolean][] = [];
    const tools: [string, string][] = [];
    const specs: string[] = [];
    let links = 0;
    for (const item of chosen) {
      const becomes = item.becomes;
      if (becomes.kind === "versions") {
        versions.push([becomes.source, becomes.tool, makesDefault(item)]);
        links += becomes.links;
      } else if (becomes.kind === "tool") tools.push([becomes.tool, becomes.version]);
      else if (becomes.kind === "package") specs.push(becomes.spec);
    }
    const already = chosen.filter((item) => item.becomes.kind === "package" && item.installed).length;
    const install = tools.length + chosen.filter((item) => item.becomes.kind === "package" && !item.installed).length;
    const defaultChanges = chosen.filter(makesDefault).length;
    return { versions, tools, specs, links, already, install, defaultChanges };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, defaults]);

  const addBrewfile = async () => {
    setError(null);
    try {
      const file = await api.readBrewfile();
      if (file) {
        setExtraBrewfiles((current) => [...current.filter((existing) => existing.path !== file.path), file]);
      }
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const addPackageList = async () => {
    setError(null);
    try {
      const list = await api.readPackageList();
      if (list) {
        const names = new Set(list.map((pkg) => `${pkg.manager}:${pkg.name}`));
        setExtraLists((current) => [...current.filter((pkg) => !names.has(`${pkg.manager}:${pkg.name}`)), ...list]);
      }
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const dryRun = () =>
    run({
      action: { kind: "importDryRun", versions: plan.versions, tools: plan.tools, packages: plan.specs },
      title: "Dry run",
      description: [
        plan.tools.length || plan.specs.length ? "mise checks what it would install for your picks." : "",
        plan.versions.length
          ? "mise has no dry run for linking versions, so powermise lists the exact commands Import would run for those."
          : "",
        "Nothing is written, linked, or installed.",
      ]
        .filter(Boolean)
        .join(" "),
      verb: "Run Dry Run",
    });

  const importAction: MiseAction = {
    kind: "applyImport",
    versions: plan.versions,
    tools: plan.tools,
    packages: plan.specs,
  };

  const openReview = async () => {
    setError(null);
    try {
      const [file, command] = await Promise.all([
        api.importFilePreview(plan.tools, plan.specs),
        api.describe(importAction),
      ]);
      setReview({ ...file, command });
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const apply = async () => {
    setError(null);
    const done = importSummary(chosen, makesDefault);
    const managers = chosen.flatMap(({ becomes }) =>
      becomes.kind === "versions" ? [{ source: becomes.source, tool: becomes.tool }] : [],
    );
    try {
      if (plan.tools.length || plan.specs.length) await api.writeImport(plan.tools, plan.specs);
      setReview(null);
      run({
        action: importAction,
        title: "Importing",
        description: "",
        verb: "Import",
        autoStart: true,
        finished: {
          title: "Import finished",
          content: (
            <ImportFinished done={done} managers={managers} miseConfigDir={context.env.miseConfigDir} />
          ),
        },
      });
      setPicked(new Map());
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const platform = context.env.hostTarget;
  const brewfiles = platform === "win32" ? [] : [...(scan.data?.brewfiles ?? []), ...extraBrewfiles];
  const sources = [
    ...new Set((imports.data ?? []).map((entry) => SOURCE_LABEL[entry.source])),
    ...(platform !== "win32" && scan.data && scan.data.homebrew.formulas.length + scan.data.homebrew.casks.length
      ? [`Homebrew (${scan.data.homebrew.formulas.length} formulas, ${scan.data.homebrew.casks.length} casks)`]
      : []),
    ...brewfiles.map((file) => prettyPath(file.path, context.env.home)),
    ...(platform === "darwin" && scan.data?.masApps.length ? [`App Store (${scan.data.masApps.length})`] : []),
    ...(platform === "win32"
      ? (["winget", "scoop", "choco"] as const).flatMap((manager) => {
          const count = (scan.data?.windowsPackages ?? []).filter((pkg) => pkg.manager === manager).length;
          return count ? [`${WINDOWS_MANAGER[manager]} (${count})`] : [];
        })
      : []),
    ...(platform === "win32" ? [...new Set(extraLists.map((pkg) => pkg.foundIn))] : []),
  ];

  return (
    <div className="content">
      <div className="page import-page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Import</h1>
            <p className="page-subtitle">
              Bring over what you already have — versions from other version managers,{" "}
              {platform === "darwin"
                ? "Homebrew and a Brewfile, App Store apps, "
                : platform === "win32"
                  ? "tools from winget and Scoop, "
                  : "Homebrew and a Brewfile, "}
              and command-line packages. Pick what to import, try a dry run, and powermise adds it to one file of its own
              in your mise config.
            </p>
          </div>
          <div className="detail-actions">
            {platform === "win32" ? (
              <button
                className="button"
                title="A winget export, scoop export, or Chocolatey packages.config file"
                onClick={() => void addPackageList()}
              >
                <FileUp size={14} /> Add an Export File…
              </button>
            ) : (
              <button className="button" onClick={() => void addBrewfile()}>
                <FileUp size={14} /> Add a Brewfile…
              </button>
            )}
          </div>
        </div>

        {loading && (
          <p className="field-hint">
            <Loader2 size={12} className="spin" /> Looking around this computer…
          </p>
        )}
        {error && (
          <div className="callout error selectable">
            <AlertTriangle size={14} />
            <span>{error}</span>
          </div>
        )}
        {!loading && sources.length > 0 && (
          <p className="section-note">
            <ScanSearch size={12} aria-hidden /> Found: {sources.join(" · ")}
          </p>
        )}
        {conflicts.data && conflicts.data.length > 0 && (
          <div className="callout warn">
            <AlertTriangle size={14} />
            <span>
              {[...new Set(conflicts.data.map((conflict) => conflict.manager))].join(", ")} still{" "}
              {conflicts.data.length === 1 ? "turns" : "turn"} on in your shell startup files.{" "}
              <button className="link-button" onClick={() => navigate({ kind: "health" })}>
                See which lines in Health
              </button>
            </span>
          </div>
        )}
        {!loading && items.length === 0 && (
          <div className="empty">
            <h3>Nothing to bring over</h3>
            <p>
              mise already has everything powermise found.
              {platform === "win32"
                ? " Have a winget, Scoop, or Chocolatey export from another PC? Add it above."
                : " Have a Brewfile somewhere else? Add it above."}
            </p>
          </div>
        )}

        {groups(platform).map((group) => {
          const rows = items.filter((item) => item.group === group.id);
          if (!rows.length) return null;
          const selectable = rows.filter((item) => item.becomes.kind !== "unsupported");
          const all = selectable.every(isPicked);
          return (
            <Section key={group.id} title={`${group.title} (${rows.length})`} note={group.note}>
              {selectable.length > 0 && (
              <div className="detail-actions" style={{ marginBottom: 8 }}>
                <button
                  className="link-button"
                  onClick={() => setPicked((current) => {
                    const next = new Map(current);
                    for (const row of selectable) next.set(row.key, !all);
                    return next;
                  })}
                >
                  {all ? "Select none" : "Select all"}
                </button>
              </div>
              )}
              <div className="list">
                {rows.map((item) => (
                  <div className="list-row import-row" key={item.key}>
                    {item.becomes.kind === "unsupported" ? (
                      <div className="import-row-main" title={item.becomes.reason}>
                        <span className="import-row-spacer" aria-hidden />
                        <div className="row-main">
                          <div className="row-title">{item.title}</div>
                          <div className="row-subtitle">{item.detail}</div>
                        </div>
                      </div>
                    ) : (
                    <button
                      className="import-row-main"
                      onClick={() => toggle(item.key, !isPicked(item))}
                      role="checkbox"
                      aria-checked={isPicked(item)}
                    >
                      <Checkbox checked={isPicked(item)} />
                      <div className="row-main">
                        <div className="row-title">{item.title}</div>
                        <div className="row-subtitle">{item.detail}</div>
                      </div>
                    </button>
                    )}
                    <div className="row-trailing">
                      {item.becomes.kind === "versions" &&
                        item.becomes.defaultVersion &&
                        item.becomes.links > 0 &&
                        isPicked(item) && (
                          <button
                            className="import-default"
                            role="checkbox"
                            aria-checked={makesDefault(item)}
                            onClick={() => {
                              const next = !makesDefault(item);
                              setDefaults((current) => new Map(current).set(item.key, next));
                            }}
                          >
                            <Checkbox checked={makesDefault(item)} />
                            <span>
                              Make {item.becomes.defaultVersion} the default
                              {item.becomes.current && ` instead of ${item.becomes.current}`}
                            </span>
                          </button>
                        )}
                      <span className="badge mono" title={BECOMES_LABEL(item.becomes)}>
                        {BECOMES_LABEL(item.becomes)}
                      </span>
                      {item.becomes.kind === "unsupported" ? (
                        <span className="badge orange">Keep in Chocolatey</span>
                      ) : item.becomes.kind !== "versions" && (
                        <span className={`badge${item.installed ? " green" : ""}`}>
                          {item.installed ? "Already installed" : "Will install"}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          );
        })}

        {chosen.length > 0 && (
          <div className="import-bar">
            <span>
              <strong>{chosen.length} selected</strong>
              {plan.already ? ` · ${plan.already} already installed` : ""}
              {plan.install ? ` · ${plan.install} to install` : ""}
              {plan.links ? ` · ${plan.links} ${plan.links === 1 ? "version" : "versions"} to link` : ""}
              {plan.defaultChanges ? ` · ${plan.defaultChanges} default ${plan.defaultChanges === 1 ? "change" : "changes"}` : ""}
            </span>
            <div className="detail-actions">
              <button className="button" onClick={dryRun}>
                Dry Run
              </button>
              <button className="button primary" onClick={() => void openReview()}>
                Review & Import…
              </button>
            </div>
          </div>
        )}
      </div>

      <Sheet open={!!review} onDismiss={() => setReview(null)} labelledBy="import-review-title">
        <div className="sheet-head">
          <h2 id="import-review-title">Import {chosen.length} {chosen.length === 1 ? "thing" : "things"}?</h2>
          <p>
            {plan.tools.length || plan.specs.length
              ? `powermise adds them to ${review ? prettyPath(review.path, context.env.home) : "its import file"}, then mise installs what isn’t here yet. Anything already installed stays as it is.`
              : "mise links the versions where they are."}
            {plan.defaultChanges
              ? " The defaults you kept checked are set in your global mise config (mise use -g)."
              : " Your global mise config isn’t changed."}
          </p>
        </div>
        <div className="sheet-body">
          {review && (plan.tools.length > 0 || plan.specs.length > 0) && (
            <>
              <div className="side-heading" style={{ marginTop: 0 }}>
                {review.change.kind === "create" ? "New file" : "Updated file"}
              </div>
              <pre className="code-view selectable">{review.contents}</pre>
            </>
          )}
          <div className="side-heading">Then mise runs</div>
          {/* Exactly what Import runs, one command to a line. */}
          <div className="command-list">
            {review?.command.split(" && ").map((command) => <CommandBlock key={command} command={command} />)}
          </div>
        </div>
        <div className="sheet-foot">
          <button className="button large" onClick={() => setReview(null)}>
            Cancel
          </button>
          <button className="button primary large" onClick={() => void apply()}>
            Import
          </button>
        </div>
      </Sheet>
    </div>
  );
}

/** What an import did, in words, from the picks it ran. */
function importSummary(chosen: ImportItem[], makesDefault: (item: ImportItem) => boolean): string[] {
  const lines: string[] = [];
  const tools: string[] = [];
  let installed = 0;
  let recorded = 0;
  for (const item of chosen) {
    const { becomes } = item;
    if (becomes.kind === "versions") {
      const from = `${toolLabel(becomes.tool)} from ${SOURCE_LABEL[becomes.source]}`;
      if (becomes.links) lines.push(`${from}: ${becomes.links} ${becomes.links === 1 ? "version" : "versions"} linked`);
      if (makesDefault(item)) lines.push(`${toolLabel(becomes.tool)} ${becomes.defaultVersion} is now your default`);
    } else if (becomes.kind === "tool") tools.push(becomes.tool);
    else if (becomes.kind === "package") item.installed ? recorded++ : installed++;
  }
  if (tools.length) {
    const shown = tools.slice(0, 5).join(", ");
    lines.push(`Now mise tools: ${shown}${tools.length > 5 ? `, and ${tools.length - 5} more` : ""}`);
  }
  if (installed) lines.push(`${installed} ${installed === 1 ? "package" : "packages"} installed`);
  if (recorded) lines.push(`${recorded} already installed, now in your mise config`);
  return lines;
}

/** The end of an import: what changed, and the one thing powermise leaves to
 *  you — turning off a version manager that can still win over mise. */
function ImportFinished({
  done,
  managers,
  miseConfigDir,
}: {
  done: string[];
  managers: { source: ImportSource; tool: string }[];
  miseConfigDir: string;
}) {
  const conflicts = useAsync(() => (managers.length ? api.shellConflicts() : Promise.resolve([])), []);
  // Read again: the import just changed it.
  const inventory = useAsync(() => api.installed(), []);
  const hasDefault = (tool: string) =>
    !!inventory.data?.[tool]?.some((version) => version.source && isGlobalPath(version.source.path, miseConfigDir));
  const left = (conflicts.data ?? []).filter((conflict) => managers.some(({ source }) => source === conflict.manager));
  // Turning a manager off before mise has a default leaves the terminal
  // without that tool, so that comes first.
  const noDefault = managers.filter(
    ({ source, tool }) => left.some((conflict) => conflict.manager === source) && !hasDefault(tool),
  );
  const names = [...new Set(left.map((conflict) => conflict.manager))].join(" and ");

  return (
    <>
      <ul className="import-done">
        {done.map((line) => (
          <li key={line}>
            <CheckCircle2 size={15} className="outcome-icon succeeded" aria-hidden /> {line}
          </li>
        ))}
      </ul>
      {conflicts.data && inventory.data && left.length > 0 && (
        <>
          <div className="side-heading">One thing left: turn off {names} in your terminal</div>
          {noDefault.length > 0 && (
            <p className="field-hint">
              First pick a default {noDefault.map(({ tool }) => toolLabel(tool)).join(" and ")} in My Tools. Until then,
              your terminal still needs {[...new Set(noDefault.map(({ source }) => SOURCE_LABEL[source]))].join(" and ")}.
            </p>
          )}
          <div className="list">
            <ShellConflictRows conflicts={left} />
          </div>
        </>
      )}
      {conflicts.data && left.length === 0 && (
        <p className="field-hint">Open a new terminal window to start using them.</p>
      )}
    </>
  );
}
