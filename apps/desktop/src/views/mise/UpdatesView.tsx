import type { ReactNode } from "react";
import { CheckCircle2, Folder, Loader2 } from "lucide-react";
import { api, type OutdatedTool } from "../../api";
import type { AppContext } from "../../App";
import { useAsync } from "../../hooks";
import { homeFrom, isMajorUpgrade, sourceLabel, upgradeTarget } from "../../mise";
import { Monogram, Switch } from "../../components/ui";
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
              Newer versions of the tools you use. Upgrading installs the new version and updates
              the config file that asked for it.
            </p>
          </div>
          {routine.length > 0 && (
            <button
              className="button primary large"
              onClick={() =>
                run({
                  action: { kind: "upgrade", tools: routine.map((entry) => entry.name) },
                  title: routine.length === 1 ? `Upgrade ${routine[0].name}?` : `Upgrade ${routine.length} tools?`,
                  description: `${routine.map(change).join(", ")}.${major.length ? " Major versions are left as they are." : ""}`,
                  verb: "Upgrade",
                })
              }
            >
              Upgrade {routine.length} {routine.length === 1 ? "Tool" : "Tools"}
            </button>
          )}
        </div>

        {!mise.outdated && (
          <div className="empty">
            <Loader2 size={20} className="spin" />
          </div>
        )}

        {mise.outdated && entries.length === 0 && projects.length === 0 && (
          <div className="empty">
            <CheckCircle2 size={28} color="var(--green)" />
            <h3>Everything is up to date</h3>
            <p>powermise checks again whenever you open this page.</p>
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
                    onClick={() =>
                      run({
                        action: { kind: "upgradeProject", project: project.path, tools: safe.map((entry) => entry.name) },
                        title: `Upgrade ${safe.length} tools in ${project.name}?`,
                        description: `${safe.map(change).join(", ")}. mise updates ${project.name}’s own config to match. Your global tools aren’t touched.`,
                        verb: "Upgrade",
                      })
                    }
                  >
                    Upgrade {safe.length} Tools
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
