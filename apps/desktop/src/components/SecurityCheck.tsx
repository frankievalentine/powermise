import { useState } from "react";
import { AlertTriangle, CheckCircle2, Folder, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { api, type AuditReport, type MiseAction, type OutdatedTool, type Vulnerability } from "../api";
import type { AppContext } from "../App";
import { useAsync } from "../hooks";
import { isMajorUpgrade, upgradeTarget } from "../mise";

import { ExternalLinkButton, UpdateMise, canOpen } from "./machine";
import { Sheet } from "./Sheet";
import { Section } from "./ui";

const SEVERITIES = ["critical", "high", "medium", "low"];

/** Worst first; ones nobody rated last. */
const rank = (severity: string | null) => {
  const index = SEVERITIES.indexOf(severity ?? "");
  return index < 0 ? SEVERITIES.length : index;
};

/** One tool version with known problems, and who asks for it. */
interface Finding {
  tool: string;
  version: string;
  project: { path: string; name: string } | null;
  problems: Vulnerability[];
}

function findings(report: AuditReport, project: Finding["project"]): Finding[] {
  const byTool = new Map<string, Finding>();
  for (const problem of report.vulnerabilities) {
    const key = `${problem.tool}@${problem.version}`;
    const finding = byTool.get(key) ?? { tool: problem.tool, version: problem.version, project, problems: [] };
    finding.problems.push(problem);
    byTool.set(key, finding);
  }
  const all = [...byTool.values()];
  for (const finding of all) finding.problems.sort((a, b) => rank(a.severity) - rank(b.severity));
  return all.sort((a, b) => rank(a.problems[0].severity) - rank(b.problems[0].severity) || a.tool.localeCompare(b.tool));
}

const count = (total: number) => `${total} known ${total === 1 ? "problem" : "problems"}`;

function SeverityBadge({ severity }: { severity: string | null }) {
  const color = severity === "critical" || severity === "high" ? " red" : severity === "medium" ? " orange" : "";
  const label = severity ? severity[0].toUpperCase() + severity.slice(1) : "Not rated";
  return <span className={`badge${color}`}>{label}</span>;
}

/** Looks up the tools you use in OSV.dev (`mise audit`) when asked, and
 *  offers the newer version of each one with a known problem. */
export function SecurityCheck({ context }: { context: AppContext }) {
  const { mise, run } = context;
  const { report, revision, checking, error } = mise.security;
  const [open, setOpen] = useState<Finding | null>(null);
  // Newer versions for the projects' tools; the global ones are already known.
  const inProjects = !!report?.projects.some((project) => project.report.vulnerabilities.length);
  const projectUpdates = useAsync(
    () => (inProjects ? api.projectUpdates() : Promise.resolve([])),
    [inProjects, mise.revision],
  );

  // An older mise can't check; say so rather than hide it.
  if (!mise.info?.path || !mise.info.supported) return null;
  if (!mise.info.canAudit) {
    return (
      <Section title="Security">
        <div className="list prose">
          <div className="list-row">
            <ShieldCheck size={16} color="var(--text-secondary)" />
            <div className="row-main">
              <div className="row-title">Check your tools for known security problems</div>
              <div className="row-subtitle">This needs mise 2026.11.12 or newer.</div>
            </div>
            <UpdateMise context={context} />
          </div>
        </div>
      </Section>
    );
  }

  const all = report
    ? [...findings(report.global, null), ...report.projects.flatMap(({ path, name, report }) => findings(report, { path, name }))]
    : [];
  const unchecked = report
    ? [...new Set([report.global, ...report.projects.map((project) => project.report)].flatMap((entry) => entry.unchecked.map(({ tool }) => tool)))].sort()
    : [];
  const stale = !!report && revision !== mise.revision;

  const newer = (finding: Finding): OutdatedTool | undefined => {
    const outdated = finding.project
      ? projectUpdates.data?.find((project) => project.path === finding.project!.path)?.outdated
      : mise.outdated;
    const entry = outdated?.[finding.tool];
    return entry?.current === finding.version ? entry : undefined;
  };
  const upgrade = (finding: Finding, entry: OutdatedTool) => {
    const action: MiseAction = finding.project
      ? { kind: "upgradeProject", project: finding.project.path, tools: [finding.tool] }
      : { kind: "upgrade", tools: [finding.tool] };
    run({
      action,
      title: `Upgrade ${finding.tool}${finding.project ? ` in ${finding.project.name}` : ""}?`,
      description: `${finding.tool} ${finding.version} → ${upgradeTarget(entry)}. Check again afterwards to see whether the new version has known problems too.${isMajorUpgrade(entry) ? " This is a major version, so check that your projects and scripts work with it." : ""}`,
      verb: "Upgrade",
    });
  };

  return (
    <Section
      title="Security"
      note="Looks up the tools you and your projects use in OSV.dev, a public list of known security problems. It sends their names and versions, and only when you click."
    >
      <div className="list prose">
        <div className="list-row">
          {checking ? (
            <Loader2 size={16} className="spin" />
          ) : all.length ? (
            <ShieldAlert size={16} color="var(--orange)" />
          ) : report ? (
            <CheckCircle2 size={16} color="var(--green)" />
          ) : (
            <ShieldCheck size={16} color="var(--text-secondary)" />
          )}
          <div className="row-main" aria-live="polite">
            <div className="row-title">
              {checking
                ? "Checking…"
                : !report
                  ? "Not checked yet"
                  : all.length
                    ? `${all.length} ${all.length === 1 ? "tool has" : "tools have"} known problems`
                    : "No known problems found"}
            </div>
            {report && !checking && (stale || unchecked.length > 0 || report.failed.length > 0) && (
              <div className="row-subtitle">
                {[
                  stale && "Something changed since this check, so check again to be sure.",
                  unchecked.length > 0 && `OSV.dev doesn’t cover ${unchecked.join(", ")}.`,
                  report.failed.length > 0 && `Couldn’t check ${report.failed.join(", ")}.`,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </div>
            )}
          </div>
          <button className="button" onClick={mise.checkSecurity} disabled={checking}>
            {report ? "Check Again" : "Check for Problems"}
          </button>
        </div>
        {all.map((finding) => {
          const entry = newer(finding);
          return (
            <div className="list-row" key={`${finding.project?.path ?? ""}:${finding.tool}@${finding.version}`}>
              <div className="row-main">
                <div className="row-title">
                  {finding.tool} <span className="mono">{finding.version}</span>
                </div>
                <div className="row-subtitle">
                  {finding.project ? (
                    <>
                      <Folder size={11} aria-hidden /> {finding.project.name}
                    </>
                  ) : (
                    "Global"
                  )}
                  {` · ${count(finding.problems.length)}`}
                  {!entry && !stale && !projectUpdates.loading && " · no newer version yet"}
                </div>
              </div>
              <div className="row-trailing">
                <SeverityBadge severity={finding.problems[0].severity} />
                <button className="button" onClick={() => setOpen(finding)} aria-label={`Details for ${finding.tool} ${finding.version}`}>
                  Details
                </button>
                {entry && (
                  <button className="button" onClick={() => upgrade(finding, entry)} aria-label={`Upgrade ${finding.tool} to ${upgradeTarget(entry)}`}>
                    Upgrade to {upgradeTarget(entry)}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {error && (
        <div className="callout error selectable" role="alert">
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}
      <Sheet open={!!open} onDismiss={() => setOpen(null)} labelledBy="security-title">
        {open && (
          <>
            <div className="sheet-head">
              <h2 id="security-title">
                {open.tool} {open.version}
              </h2>
              <p>{count(open.problems.length)}, worst first. Not all of them affect how you use {open.tool}.</p>
            </div>
            <div className="sheet-body">
              <div className="list prose">
                {open.problems.map((problem) => (
                  <div className="list-row" key={problem.id}>
                    <div className="row-main">
                      <div className="row-title">{problem.summary ?? problem.id}</div>
                      <div className="row-subtitle">
                        {canOpen(problem.url) ? (
                          <ExternalLinkButton url={problem.url}>{problem.id}</ExternalLinkButton>
                        ) : (
                          <span className="selectable">{problem.id}</span>
                        )}
                        {problem.fixed.length > 0 && ` · fixed in ${problem.fixed.join(", ")}`}
                      </div>
                    </div>
                    <SeverityBadge severity={problem.severity} />
                  </div>
                ))}
              </div>
            </div>
            <div className="sheet-foot">
              <button className="button large" onClick={() => setOpen(null)}>
                Done
              </button>
            </div>
          </>
        )}
      </Sheet>
    </Section>
  );
}
