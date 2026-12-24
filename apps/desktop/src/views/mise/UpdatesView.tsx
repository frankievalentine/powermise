import type { ReactNode } from "react";
import { CheckCircle2, Folder, Loader2, RefreshCw, SquareTerminal } from "lucide-react";
import { api, packageRef, type OutdatedTool, type PackageUpdate } from "../../api";
import type { AppContext } from "../../App";
import { useAsync } from "../../hooks";
import { homeFrom, isFont, isMajorUpgrade, packagesToUpgrade, sourceLabel, upgradeTarget } from "../../mise";
import { Monogram, Switch } from "../../components/ui";
import { SecurityCheck } from "../../components/SecurityCheck";
import { MyToolsTabs } from "../../components/SectionTabs";

/** Global switches for automatic updates (mise 2026.10+), shown only when
 *  the installed mise has them. */
const AUTO_UPDATES: { key: string; title: string; description: string }[] = [
  {
    key: "tool_update.global_auto",
    title: "Keep global tools up to date",
    description: "mise upgrades the tools in your global config in the background, within the versions it asks for.",
  },
  {
    key: "self_update.auto",
    title: "Keep mise up to date",
    description: "mise updates itself in the background when a new release is out.",
  },
];

export function UpdatesView({ context }: { context: AppContext }) {
  const { mise, env, navigate, run } = context;
  const home = homeFrom(env);
  const entries = Object.values(mise.outdated ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  const projectUpdates = useAsync(() => api.projectUpdates(), [mise.revision]);
  const settings = useAsync(() => api.settings(), [mise.revision]);
  const autoSettings = AUTO_UPDATES.flatMap((item) => {
    const setting = settings.data?.find((entry) => entry.key === item.key);
    // Packaged installs (Homebrew, apt, …) can't update themselves.
    if (item.key === "self_update.auto" && mise.doctor?.self_update_available === false) return [];
    return setting ? [{ ...item, on: setting.value === true }] : [];
  });
  const projects = projectUpdates.data ?? [];
  const routine = entries.filter((entry) => !isMajorUpgrade(entry));
  const major = entries.filter(isMajorUpgrade);
  const packages = mise.packages?.updates ?? [];
  // What one click can do: an installer that asks for a password can't run here.
  const readyPackages = packagesToUpgrade(mise.packages).filter((entry) => !entry.needsTerminal);
  const ready = routine.length + readyPackages.length;
  const checked = !!mise.outdated && !!mise.packages;

  const upgradePackages = (list: PackageUpdate[]) =>
    run({
      action: { kind: "upgradeAll", tools: [], packages: list.map(packageRef) },
      title: list.length === 1 ? `Upgrade ${packageTitle(list[0])}?` : `Upgrade ${list.length} ${packageNoun(list)}?`,
      description: `${list.map(packageChange).join(", ")}.${quitsApps(list)}`,
      verb: "Upgrade",
    });
  const upgradeInTerminal = (entry: PackageUpdate) =>
    void api
      .upgradePackageInTerminal(entry)
      // It finishes over there; look again when you come back.
      .then(() => window.addEventListener("focus", mise.refresh, { once: true }))
      .catch((reason: Error) => window.alert(reason.message));

  const upgradeOne = (entry: OutdatedTool) =>
    run({
      action: { kind: "upgrade", tools: [entry.name] },
      title: `Upgrade ${entry.name}?`,
      description: `${change(entry)}.${isMajorUpgrade(entry) ? " This is a major version, so check that your projects and scripts work with it. Projects that ask for their own version keep it." : ""}`,
      verb: "Upgrade",
    });
  const globalSource = (entry: OutdatedTool) =>
    entry.source
      ? sourceLabel(
          { version: entry.current ?? "", install_path: "", installed: true, active: true, source: entry.source },
          env.miseConfigDir,
          home,
        )
      : "Installed";
  const globalRow = (entry: OutdatedTool) => (
    <UpdateRow
      key={entry.name}
      entry={entry}
      note={`${globalSource(entry)}${pinned(entry) ? " · pinned — the config will be updated" : ""}`}
      onOpen={() => navigate({ kind: "tool", name: entry.name })}
      onUpgrade={() => upgradeOne(entry)}
    />
  );

  return (
    <div className="content">
      <div className="page">
        <MyToolsTabs context={context} current="updates" />
        <div className="page-header">
          <div>
            <h1 className="page-title">My Tools</h1>
            <p className="page-subtitle">
              Newer versions of your tools
              {env.hostTarget === "darwin"
                ? ", Homebrew packages, apps, and fonts"
                : env.hostTarget === "win32"
                  ? ""
                  : " and Homebrew packages"}
              .
              Upgrading a tool also updates the config file that asked for it.
            </p>
          </div>
          <div className="detail-actions">
            <button className="button large" onClick={mise.refresh}>
              <RefreshCw size={14} /> Check Again
            </button>
            {ready > 0 && (
              <button
                className="button primary large"
                aria-label={`Upgrade ${ready} ${ready === 1 ? "item" : "items"}`}
                onClick={() =>
                  run({
                    action: readyPackages.length
                      ? {
                          kind: "upgradeAll",
                          tools: routine.map((entry) => entry.name),
                          packages: readyPackages.map(packageRef),
                        }
                      : { kind: "upgrade", tools: routine.map((entry) => entry.name) },
                    title: `Upgrade ${[
                      routine.length ? `${routine.length} ${routine.length === 1 ? "tool" : "tools"}` : "",
                      readyPackages.length ? `${readyPackages.length} ${packageNoun(readyPackages)}` : "",
                    ]
                      .filter(Boolean)
                      .join(" and ")}?`,
                    description: `${[...routine.map(change), ...readyPackages.map(packageChange)].join(", ")}.${major.length ? " Major versions are left as they are." : ""}${quitsApps(readyPackages)}`,
                    verb: "Upgrade",
                  })
                }
              >
                Upgrade <span className="button-count">{ready}</span>
              </button>
            )}
          </div>
        </div>

        {(!mise.outdated || (!mise.packages && entries.length === 0)) && (
          <div className="empty">
            <Loader2 size={20} className="spin" />
          </div>
        )}

        {checked && entries.length === 0 && packages.length === 0 && projects.length === 0 && !mise.packages?.errors.length && (
          <div className="empty">
            <CheckCircle2 size={28} color="var(--green)" />
            <h3>Everything is up to date</h3>
            <p>powermise checks when it opens and after every change.</p>
            <button className="button large" onClick={() => navigate({ kind: "discover" })}>
              Discover More Tools
            </button>
          </div>
        )}

        {routine.length > 0 && (
          <section className="section">
            <h2 className="section-title">Routine updates</h2>
            <div className="list">{routine.map(globalRow)}</div>
          </section>
        )}
        {major.length > 0 && (
          <section className="section">
            <h2 className="section-title">Major versions</h2>
            <p className="section-note">
              These can change how your projects and scripts behave, so you upgrade them one at a time.
            </p>
            <div className="list">{major.map(globalRow)}</div>
          </section>
        )}
        <PackageSection
          title="Homebrew packages"
          list={packages.filter((entry) => entry.kind === "formula")}
          onUpgrade={upgradePackages}
          onTerminal={upgradeInTerminal}
        />
        <PackageSection
          title="Apps"
          list={packages.filter((entry) => entry.kind === "cask" && !isFont(entry))}
          onUpgrade={upgradePackages}
          onTerminal={upgradeInTerminal}
        />
        <PackageSection
          title="Fonts"
          note="Kept out of the button at the top: one Nerd Fonts release can download dozens of them again."
          list={packages.filter(isFont)}
          onUpgrade={upgradePackages}
          onTerminal={upgradeInTerminal}
        />
        {!mise.packages && entries.length > 0 && env.hostTarget !== "win32" && (
          <p className="section-note">
            <Loader2 size={12} className="spin" aria-hidden /> Checking Homebrew packages and apps…
          </p>
        )}
        {mise.packages?.errors.map((error) => (
          <div className="callout warn selectable" key={error}>
            <span>Couldn’t check every package. {error}</span>
          </div>
        ))}
        {projects.map((project) => {
          const all = Object.values(project.outdated).sort(
            (a, b) => Number(isMajorUpgrade(a)) - Number(isMajorUpgrade(b)) || a.name.localeCompare(b.name),
          );
          const safe = all.filter((entry) => !isMajorUpgrade(entry));
          return (
            <section className="section" key={project.path}>
              <div className="section-heading-row">
                <h2 className="section-title">
                  <Folder size={14} aria-hidden /> {project.name}
                </h2>
                {safe.length > 1 && (
                  <button
                    className="button"
                    aria-label={`Upgrade ${safe.length} tools in ${project.name}`}
                    onClick={() =>
                      run({
                        action: { kind: "upgradeProject", project: project.path, tools: safe.map((entry) => entry.name) },
                        title: `Upgrade ${safe.length} tools in ${project.name}?`,
                        description: `${safe.map(change).join(", ")}. mise updates ${project.name}’s own config to match. Your global tools aren’t touched.`,
                        verb: "Upgrade",
                      })
                    }
                  >
                    Upgrade <span className="button-count">{safe.length}</span>
                  </button>
                )}
              </div>
              <div className="list">
                {all.map((entry) => (
                  <UpdateRow
                    key={entry.name}
                    entry={entry}
                    note={pinned(entry) ? "Pinned — the project’s config will be updated" : null}
                    badge={isMajorUpgrade(entry) ? <span className="badge">Major version</span> : null}
                    onUpgrade={() =>
                      run({
                        action: { kind: "upgradeProject", project: project.path, tools: [entry.name] },
                        title: `Upgrade ${entry.name} in ${project.name}?`,
                        description: `${change(entry)}, in ${project.name}’s config.${isMajorUpgrade(entry) ? " This is a major version, so check that the project works with it." : ""}`,
                        verb: "Upgrade",
                      })
                    }
                  />
                ))}
              </div>
            </section>
          );
        })}

        <SecurityCheck context={context} />

        {settings.data && autoSettings.length === 0 && (
          <section className="section">
            <h2 className="section-title">Automatic updates</h2>
            <p className="section-note">
              Updating tools and mise in the background needs mise 2026.10 or newer.{" "}
              <button className="link-button" onClick={() => navigate({ kind: "health" })}>
                Update mise in Health
              </button>
            </p>
          </section>
        )}

        {autoSettings.length > 0 && (
          <section className="section">
            <h2 className="section-title">Automatic updates</h2>
            <div className="list prose">
              {autoSettings.map((item) => (
                <div className="list-row" key={item.key}>
                  <div className="row-main">
                    <div className="row-title">{item.title}</div>
                    <div className="row-subtitle">{item.description}</div>
                  </div>
                  <Switch
                    checked={item.on}
                    label={item.title}
                    onChange={(next) =>
                      run({
                        action: { kind: "setSetting", key: item.key, value: String(next) },
                        title: `${next ? "Turn on" : "Turn off"} “${item.title}”?`,
                        description: "mise writes this setting to your global config.",
                        verb: next ? "Turn On" : "Turn Off",
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

const packageTitle = (entry: PackageUpdate) => entry.title ?? entry.name.split("/").pop() ?? entry.name;

const packageChange = (entry: PackageUpdate) =>
  `${packageTitle(entry)} ${entry.current ? `${shortVersion(entry.current)} → ` : ""}${shortVersion(entry.latest)}`;

/** Casks add a build after a comma (`27.6.0,868`), which can be a long hash. */
const shortVersion = (version: string) => version.split(",")[0];

const packageNoun = (list: PackageUpdate[]) => {
  const word = list.every((entry) => entry.kind === "cask") ? (list.every(isFont) ? "font" : "app") : "package";
  return list.length === 1 ? word : `${word}s`;
};

const quitsApps = (list: PackageUpdate[]) =>
  list.some((entry) => entry.kind === "cask" && !isFont(entry)) ? " Apps that are open may be quit, so save your work first." : "";

function PackageSection({
  title,
  note,
  list,
  onUpgrade,
  onTerminal,
}: {
  title: string;
  note?: string;
  list: PackageUpdate[];
  onUpgrade: (list: PackageUpdate[]) => void;
  onTerminal: (entry: PackageUpdate) => void;
}) {
  if (list.length === 0) return null;
  const ready = list.filter((entry) => !entry.pinned && !entry.needsTerminal);
  return (
    <section className="section">
      <div className="section-heading-row">
        <h2 className="section-title">{title}</h2>
        {ready.length > 1 && (
          <button className="button" onClick={() => onUpgrade(ready)} aria-label={`Upgrade ${ready.length} ${packageNoun(ready)}`}>
            Upgrade <span className="button-count">{ready.length}</span>
          </button>
        )}
      </div>
      {note && <p className="section-note">{note}</p>}
      <div className="list">
        {list.map((entry) => {
          const name = packageTitle(entry);
          const about = [
            entry.name.toLowerCase() !== name.toLowerCase() ? entry.name : "",
            entry.owner === "mise" ? "Installed by mise" : "",
            entry.needsTerminal && !entry.pinned ? "Asks for your password, so it runs in your terminal" : "",
          ].filter(Boolean);
          return (
            <div className="list-row" key={`${entry.owner}:${entry.kind}:${entry.name}`}>
              <Monogram id={entry.name.split("/").pop()!} title={name} size={30} />
              <div className="row-main">
                <div className="row-title">{name}</div>
                {about.length > 0 && <div className="row-subtitle">{about.join(" · ")}</div>}
              </div>
              <div className="row-trailing">
                {entry.current && (
                  <>
                    <span className="mono">{shortVersion(entry.current)}</span>
                    <span aria-hidden>→</span>
                  </>
                )}
                <span className="mono version-pill accent">{shortVersion(entry.latest)}</span>
                {entry.pinned ? (
                  <span className="badge" title={`Homebrew holds it back until you run brew unpin ${entry.name}`}>
                    Pinned
                  </span>
                ) : entry.needsTerminal ? (
                  <button className="button" onClick={() => onTerminal(entry)} aria-label={`Upgrade ${name} in the terminal`}>
                    <SquareTerminal size={13} /> Upgrade…
                  </button>
                ) : (
                  <button className="button" onClick={() => onUpgrade([entry])} aria-label={`Upgrade ${name}`}>
                    Upgrade
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** An exact version in the config, which upgrading rewrites. */
const pinned = (entry: OutdatedTool) => !!entry.bump && entry.requested === entry.current;

const change = (entry: OutdatedTool) =>
  `${entry.name} ${entry.current ? `${entry.current} → ` : ""}${upgradeTarget(entry)}`;

function UpdateRow({
  entry,
  note,
  badge,
  onOpen,
  onUpgrade,
}: {
  entry: OutdatedTool;
  note: string | null;
  badge?: ReactNode;
  onOpen?: () => void;
  onUpgrade: () => void;
}) {
  const icon = <Monogram id={entry.name} title={entry.name} size={30} />;
  return (
    <div className="list-row">
      {onOpen ? (
        <button className="row-link" onClick={onOpen} aria-label={`Open ${entry.name}`}>
          {icon}
        </button>
      ) : (
        icon
      )}
      <div className="row-main">
        <div className="row-title">{entry.name}</div>
        {note && <div className="row-subtitle">{note}</div>}
      </div>
      <div className="row-trailing">
        {badge}
        <span className="mono">{entry.current ?? "missing"}</span>
        <span aria-hidden>→</span>
        <span className="mono version-pill accent">{upgradeTarget(entry)}</span>
        <button className="button" onClick={onUpgrade}>
          Upgrade
        </button>
      </div>
    </div>
  );
}
