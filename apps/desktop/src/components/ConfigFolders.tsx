import { useState } from "react";
import { AlertTriangle, Link2 } from "lucide-react";
import { api, type ConfigFolder } from "../api";
import type { AppContext } from "../App";
import { useAsync } from "../hooks";
import { Checkbox, Monogram, Section } from "./ui";

const BLOCKED: Record<NonNullable<ConfigFolder["blocked"]>, string> = {
  copyExists: "Your dotfiles folder already has a copy, which mise would replace. Move one of them away first.",
  linksOut: "It has links to files outside it, which moving it would break.",
  tooBig: "Too many files to check, so it stays where it is.",
};

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const label = (folder: ConfigFolder) => folder.name ?? fileName(folder.path);
/** Ticked to begin with: apps powermise knows, unless there's a reason to look first. */
const suggested = (folder: ConfigFolder) =>
  !!folder.name && !folder.blocked && !folder.mayHoldSignIns && !folder.ownRepository;

/** Config folders mise could keep in the dotfiles folder: ones already linked
 *  there, which are only recorded, and plain ones, which move and are linked
 *  back (`mise dotfiles add`). */
export function ConfigFolders({ context }: { context: AppContext }) {
  const { mise, run } = context;
  const folders = useAsync(() => api.configFolders(), [mise.revision]);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);

  if (folders.error) {
    return (
      <Section title="Config folders">
        <div className="callout error selectable">
          <AlertTriangle size={14} />
          <span>{folders.error}</span>
        </div>
      </Section>
    );
  }
  const all = folders.data ?? [];
  if (all.length === 0) return null;

  const linked = all.filter((folder) => folder.linked);
  const known = all.filter((folder) => !folder.linked && folder.name);
  const others = all.filter((folder) => !folder.linked && !folder.name);
  const isPicked = (folder: ConfigFolder) => !folder.blocked && (choices[folder.path] ?? suggested(folder));
  const picked = [...known, ...others].filter(isPicked);
  // Nothing ticked is ever out of sight.
  const short = [...known, ...others.filter(isPicked)];
  const listed = showAll || known.length === 0 ? [...known, ...others] : short;
  const more = known.length + others.length - short.length;

  const record = (list: ConfigFolder[]) =>
    run({
      action: { kind: "dotfilesAdd", paths: list.map((folder) => folder.path) },
      title: `Add ${list.length === 1 ? list[0].path : `${list.length} links`} to mise?`,
      description:
        "mise adds a line to your global config for each one, so it can make the same link on your other computers. Your files stay where they are.",
      verb: "Add",
    });
  const move = () => {
    const signIns = picked.filter((folder) => folder.mayHoldSignIns).map(label);
    run({
      action: { kind: "dotfilesAdd", paths: picked.map((folder) => folder.path) },
      title: `Add ${picked.length === 1 ? label(picked[0]) : `${picked.length} configs`} to your dotfiles?`,
      description: `mise moves each one into your dotfiles folder and leaves a link in its place, so your apps still find it.${
        signIns.length
          ? ` ${signIns.join(", ")} may hold sign-ins: check before you put your dotfiles online.`
          : ""
      }`,
      verb: "Add",
    });
  };

  return (
    <>
      {linked.length > 0 && (
        <section className="section">
          <div className="section-heading-row">
            <h2 className="section-title">Linked to your dotfiles</h2>
            {linked.length > 1 && (
              <div className="detail-actions">
                <button className="button" onClick={() => record(linked)}>
                  Add All {linked.length}…
                </button>
              </div>
            )}
          </div>
          <p className="section-note">
            These links work, but mise doesn’t know about them. Add them so mise can make them on your other computers.
          </p>
          <div className="list">
            {linked.map((folder) => (
              <div className="list-row" key={folder.path}>
                <Link2 size={16} color="var(--text-tertiary)" aria-hidden />
                <div className="row-main">
                  <div className="row-title mono selectable">{folder.path}</div>
                  <div className="row-subtitle">Links to {folder.source}</div>
                </div>
                <button className="button" aria-label={`Add ${folder.path} to mise`} onClick={() => record([folder])}>
                  Add…
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {listed.length > 0 && (
        <section className="section">
          <div className="section-heading-row">
            <h2 className="section-title">Config folders</h2>
            <div className="detail-actions">
              <button className="button" disabled={picked.length === 0} onClick={move}>
                {picked.length === 0 ? "Add…" : `Add ${picked.length} to Dotfiles…`}
              </button>
            </div>
          </div>
          <p className="section-note">
            Keep your apps’ settings in one dotfiles folder, so you can back them up and use them on another computer.
          </p>
          <div className="list">
            {listed.map((folder) => {
              const checked = isPicked(folder);
              return (
                <button
                  key={folder.path}
                  className="list-row interactive"
                  role="checkbox"
                  aria-checked={checked}
                  disabled={!!folder.blocked}
                  onClick={() => setChoices((current) => ({ ...current, [folder.path]: !checked }))}
                >
                  <Checkbox checked={checked} />
                  <Monogram id={fileName(folder.path)} title={label(folder)} size={28} plain={!folder.name} />
                  <div className="row-main">
                    <div className="row-title">{label(folder)}</div>
                    <div className="row-subtitle">
                      {folder.path}
                      {folder.blocked
                        ? ` · ${BLOCKED[folder.blocked]}`
                        : folder.ownRepository
                          ? " · Its own Git repository, so a dotfiles repository won’t include its files"
                          : ""}
                    </div>
                  </div>
                  {folder.mayHoldSignIns && !folder.blocked && <span className="badge orange">May hold sign-ins</span>}
                </button>
              );
            })}
          </div>
          {known.length > 0 && more > 0 && (
            <div className="detail-actions" style={{ marginTop: 10 }}>
              <button className="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show Fewer" : `Show ${more} More`}
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
