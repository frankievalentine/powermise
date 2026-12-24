import { useState } from "react";
import {
  FileDown,
  CheckCircle2,
  CircleAlert,
  Eye,
  GitCompare,
  History,
  Loader2,
  MonitorCog,
  RefreshCw,
  RotateCcw,
  Save,
  Undo2,
} from "lucide-react";
import { api, type MachineStatus, type Platform } from "../../api";
import type { AppContext } from "../../App";
import { useAsync } from "../../hooks";
import { ConfigFolders } from "../../components/ConfigFolders";
import { ExternalLinkButton } from "../../components/machine";
import { NewerTools } from "../../components/NewerTools";
import { Section } from "../../components/ui";

const LINUX: Platform[] = ["linux", "wsl"];
const UNIX: Platform[] = ["darwin", "linux", "wsl"];
const MAC: Platform[] = ["darwin"];

/** Titles for `mise bootstrap status` parts, the `--only` name that applies
 *  just that part (where there is one), and the systems mise applies it on
 *  (https://mise.jdx.dev/bootstrap.html); other systems hide it. */
const PARTS: Record<string, { title: string; only?: string; platforms?: Platform[] }> = {
  packages: { title: "System packages", only: "packages" },
  tools: { title: "Tools", only: "tools" },
  dotfiles: { title: "Dotfiles", only: "dotfiles" },
  repos: { title: "Git repositories", only: "repos" },
  files: { title: "Files", only: "files", platforms: UNIX },
  services: { title: "Services", only: "services" },
  user_services: { title: "User services", only: "services" },
  accounts: { title: "Users and groups", only: "accounts", platforms: LINUX },
  firewall: { title: "Firewall", only: "firewall", platforms: LINUX },
  compose: { title: "Docker Compose", only: "compose" },
  mise_shell_activate: { title: "Shell activation", only: "mise-shell-activate" },
  macos_defaults: { title: "macOS settings", only: "macos-defaults", platforms: MAC },
  macos_login_items: { title: "Login items", platforms: MAC },
  launchd: { title: "LaunchAgents", only: "macos-launchd-agents", platforms: MAC },
  systemd: { title: "systemd units", only: "linux-systemd-units", platforms: LINUX },
  login_shell: { title: "Login shell", only: "user", platforms: UNIX },
  plugin_deps: { title: "Plugin dependencies", only: "plugins" },
  secrets: { title: "Secrets" },
};

const GOOD = [
  "installed",
  "applied",
  "present",
  "set",
  "ok",
  "linked",
  "current",
  "up-to-date",
  "up_to_date",
  "configured",
  "running",
  "enabled",
  "true",
];

const titleOf = (id: string) => PARTS[id]?.title ?? id.replace(/_/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());

/** Machine setup: what the global config's `[bootstrap]` and `[dotfiles]`
 *  set up on this computer, previewed and applied with `mise bootstrap`. */
export function MachineView({ context }: { context: AppContext }) {
  const { mise, run } = context;
  const status = useAsync(() => api.machineStatus(), [mise.revision]);
  const platform = context.env.hostTarget;
  const data = status.data && {
    ...status.data,
    sections: status.data.sections.filter((section) => PARTS[section.id]?.platforms?.includes(platform) ?? true),
  };

  const preview = (only: string | null, title: string) =>
    run({
      action: { kind: "bootstrapPreview", only },
      title: `Preview ${title}?`,
      description: "mise lists what it would change. Nothing on this computer changes.",
      verb: "Preview",
    });
  const apply = (only: string | null, title: string) =>
    run({
      action: { kind: "bootstrapApply", only },
      title: `Apply ${title}?`,
      description:
        "mise sets this computer up as your config describes: it can install packages, link dotfiles, and change settings. Preview first if you’re not sure. Some steps may need an administrator password and are best run from a terminal.",
      verb: "Apply",
    });

  const pending = (data?.sections ?? []).reduce(
    (count, section) => count + section.items.filter((item) => item.state && !GOOD.includes(item.state)).length,
    0,
  );

  return (
    <div className="content">
      <div className="page">
        <div className="page-header">
          <div>
            <h1 className="page-title">This Computer</h1>
            <p className="page-subtitle">
              What your mise config sets up on this computer beyond tools — system packages, dotfiles, repositories,
              and settings — from its <code>[bootstrap]</code> and <code>[dotfiles]</code> sections.{" "}
              <ExternalLinkButton url="https://mise.jdx.dev/cli/bootstrap.html">About bootstrap</ExternalLinkButton>
            </p>
          </div>
          <div className="detail-actions">
            <button className="button large" onClick={() => context.navigate({ kind: "import" })}>
              <FileDown size={14} /> Import…
            </button>
          </div>
          {data && data.sections.length > 0 && (
            <div className="detail-actions">
              <button className="button large" onClick={() => preview(null, "everything")}>
                <Eye size={14} /> Preview
              </button>
              <button className="button primary large" onClick={() => apply(null, "everything")}>
                Apply All…
              </button>
            </div>
          )}
        </div>


        {status.error && (
          <div className="callout error selectable">
            <span>
              {status.error}
              {/only supported on (unix|linux|macos)/i.test(status.error) && (
                <>
                  <br />
                  Your config has a part this system can’t apply. In shared configs, give those entries an{" "}
                  <code>os</code> setting such as <code>os = "unix"</code> so mise skips them here.{" "}
                  <ExternalLinkButton url="https://mise.jdx.dev/bootstrap/files.html#choose-platforms">Learn more</ExternalLinkButton>
                </>
              )}
            </span>
          </div>
        )}
        {status.loading && !data && (
          <div className="empty">
            <Loader2 size={20} className="spin" />
          </div>
        )}

        {data && data.sections.length === 0 && (
          <div className="empty">
            <MonitorCog size={28} color="var(--accent)" />
            <h3>Nothing to set up yet</h3>
            <p>
              Your mise config has no <code>[bootstrap]</code> or <code>[dotfiles]</code> sections. AI Setups add system
              packages here.
            </p>
          </div>
        )}

        {data && data.sections.length > 0 && (
          <div className={`banner${pending ? " warn" : ""}`}>
            {pending ? <CircleAlert size={16} /> : <CheckCircle2 size={16} color="var(--green)" />}
            <span>
              {pending
                ? `${pending} ${pending === 1 ? "thing isn’t" : "things aren’t"} set up yet.`
                : "Everything your config describes is in place."}
            </span>
          </div>
        )}

        {data?.sections.map((section) => {
          const part = PARTS[section.id];
          const notReady = section.items.filter((item) => item.state && !GOOD.includes(item.state)).length;
          return (
            <section className="section" key={section.id}>
              <div className="section-heading-row">
                <h2 className="section-title">
                  {titleOf(section.id)}
                  {notReady > 0 && <span className="badge orange">{notReady} to apply</span>}
                </h2>
                {(part?.only || section.id === "macos_defaults") && (
                  <div className="detail-actions">
                    {section.id === "macos_defaults" && context.env.hostTarget === "darwin" && (
                      <button className="button" onClick={() => context.navigate({ kind: "macos-settings" })}>
                        Add Settings…
                      </button>
                    )}
                    {part?.only && (
                      <button className="button" onClick={() => preview(part.only!, titleOf(section.id).toLowerCase())}>
                        Preview
                      </button>
                    )}
                    {part?.only && notReady > 0 && (
                      <button className="button" onClick={() => apply(part.only!, titleOf(section.id).toLowerCase())}>
                        Apply…
                      </button>
                    )}
                  </div>
                )}
              </div>
              {section.id === "dotfiles" && context.env.hostTarget === "win32" && (
                <p className="section-note">
                  On Windows, mise links files only when Developer Mode is on, and copies them otherwise —{" "}
                  <code>symlink-each</code> always copies. For a copy, edit the original in your dotfiles folder, then apply
                  again. File permissions are ignored on Windows.
                </p>
              )}
              <div className="list">
                {section.items.map((item, index) => (
                  <div className="list-row" key={`${item.name}-${index}`}>
                    <div className="row-main">
                      <div className="row-title mono selectable">{item.name}</div>
                      {item.detail && <div className="row-subtitle">{item.detail}</div>}
                    </div>
                    {item.state && (
                      <span className={`badge ${GOOD.includes(item.state) ? "green" : "orange"}`}>{item.state}</span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        })}

        {data && <ConfigFolders context={context} />}

        {data && context.env.hostTarget === "darwin" && !data.sections.some((section) => section.id === "macos_defaults") && (
          <section className="section">
            <div className="section-heading-row">
              <h2 className="section-title">macOS settings</h2>
              <div className="detail-actions">
                <button className="button" onClick={() => context.navigate({ kind: "macos-settings" })}>
                  Add Settings…
                </button>
              </div>
            </div>
            <p className="section-note">
              Dock, Finder, keyboard, trackpad, screenshots, and more — choose settings and mise keeps this Mac set that
              way.
            </p>
          </section>
        )}

        <NewerTools context={context} />
        {data && <DotfilesHistory data={data} context={context} />}
      </div>
    </div>
  );
}

function DotfilesHistory({ data, context }: { data: MachineStatus; context: AppContext }) {
  const [url, setUrl] = useState("");
  if (!data.supportsHistory) {
    return (
      <Section title="Dotfile history">
        <p className="section-note">
          Saving checkpoints of your dotfiles and syncing them between computers needs mise 2026.10 or newer. Update
          mise from Health.
        </p>
      </Section>
    );
  }
  const history = data.history;
  if (!history) return null;
  const validUrl = /^(https:\/\/|git@|ssh:\/\/)\S+$/.test(url);
  return (
    <Section
      title="Dotfile history"
      note="mise keeps checkpoints of the files it tracks, so you can roll back — and sync them to your other computers through a Git repository."
    >
      <div className="list prose">
        <div className="list-row">
          <History size={16} color="var(--text-tertiary)" />
          <div className="row-main">
            <div className="row-title">
              {history.checkpoints} {history.checkpoints === 1 ? "checkpoint" : "checkpoints"} · {history.trackedFiles}{" "}
              tracked {history.trackedFiles === 1 ? "file" : "files"}
            </div>
            <div className="row-subtitle">
              {history.unsaved ? "There are unsaved changes." : "Nothing changed since the latest checkpoint."}
              {history.pendingOperations > 0 && ` ${history.pendingOperations} interrupted operation(s) to recover.`}
            </div>
          </div>
          <button
            className="button"
            onClick={() =>
              context.run({
                action: { kind: "dotfilesSave" },
                title: "Save a checkpoint?",
                description: "mise saves the current version of every tracked file.",
                verb: "Save",
              })
            }
          >
            <Save size={13} /> Save Checkpoint
          </button>
        </div>
        <div className="list-row">
          <RefreshCw size={16} color="var(--text-tertiary)" />
          <div className="row-main">
            <div className="row-title">{data.origin ? "Syncing with" : "Not syncing"}</div>
            <div className="row-subtitle mono selectable">
              {data.origin ?? "Connect a Git repository to share checkpoints with your other computers."}
            </div>
          </div>
          {data.origin ? (
            <button
              className="button"
              onClick={() =>
                context.run({
                  action: { kind: "dotfilesSync" },
                  title: "Sync dotfiles?",
                  description: "mise pushes your checkpoints and fetches changes from your other computers.",
                  verb: "Sync",
                })
              }
            >
              Sync
            </button>
          ) : (
            <form
              className="setting-edit"
              onSubmit={(event) => {
                event.preventDefault();
                if (!validUrl) return;
                context.run({
                  action: { kind: "dotfilesOriginSet", url },
                  title: "Connect this repository?",
                  description: "mise records it as the origin your dotfile checkpoints sync with.",
                  verb: "Connect",
                });
              }}
            >
              <input
                className="text-field mono"
                value={url}
                onChange={(event) => setUrl(event.target.value.trim())}
                placeholder="git@github.com:you/dotfiles.git"
                aria-label="Repository URL"
                spellCheck={false}
              />
              <button className="button" type="submit" disabled={!validUrl}>
                Connect…
              </button>
            </form>
          )}
        </div>
      </div>

      {data.checkpoints.length > 0 && (
        <>
          <div className="section-heading-row" style={{ marginTop: 18 }}>
            <h3 className="section-title" style={{ fontSize: 13 }}>
              Recent checkpoints
            </h3>
            <div className="detail-actions">
              <button
                className="button"
                onClick={() =>
                  context.run({
                    action: { kind: "dotfilesUndo" },
                    title: "Undo the latest change?",
                    description: "mise reverses the most recent operation on your tracked files.",
                    verb: "Undo",
                  })
                }
              >
                <Undo2 size={13} /> Undo Latest
              </button>
              <button
                className="button"
                onClick={() =>
                  void api.resolveDotfileConflicts().catch((reason: Error) => window.alert(reason.message))
                }
                title="Opens mise dotfiles conflicts in your terminal app"
              >
                <GitCompare size={13} /> Resolve Conflicts
              </button>
            </div>
          </div>
          <div className="list">
            {data.checkpoints.map((checkpoint) => (
              <div className="list-row" key={checkpoint.id}>
                <span className="config-rank mono">{checkpoint.id}</span>
                <div className="row-main">
                  <div className="row-title">{checkpoint.summary ?? checkpoint.trigger ?? `Checkpoint ${checkpoint.id}`}</div>
                  <div className="row-subtitle">
                    {[
                      checkpoint.createdAt && new Date(checkpoint.createdAt).toLocaleString(),
                      checkpoint.trigger,
                      checkpoint.machine && `on ${checkpoint.machine}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <button
                  className="button"
                  onClick={() =>
                    context.run({
                      action: { kind: "dotfilesRollback", checkpoint: checkpoint.id, dryRun: true },
                      title: `Preview rolling back to checkpoint ${checkpoint.id}?`,
                      description: "mise lists what would change. Nothing changes yet.",
                      verb: "Preview",
                    })
                  }
                >
                  Preview
                </button>
                <button
                  className="button"
                  onClick={() =>
                    context.run({
                      action: { kind: "dotfilesRollback", checkpoint: checkpoint.id, dryRun: false },
                      title: `Roll back to checkpoint ${checkpoint.id}?`,
                      description:
                        "mise returns every tracked file to this checkpoint. It saves the current versions first, so you can undo it.",
                      verb: "Roll Back",
                      destructive: true,
                    })
                  }
                >
                  <RotateCcw size={13} /> Roll Back…
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </Section>
  );
}
