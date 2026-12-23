import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import {
  api,
  type InstallerOption,
  type MiseAction,
  type MiseInfo,
  type ShellSetup,
  type SystemCheck,
} from "../../api";
import type { AppContext } from "../../App";
import { SHELL_SETUP_URL, activationCommand } from "../../health";
import { useAsync } from "../../hooks";
import { homeFrom, prettyPath } from "../../mise";
import { runJob } from "../../runJob";
import { DotHat } from "../../components/DotHat";
import { MANAGER_UPDATE, importTodo, pendingImports } from "../../components/machine";

export const WELCOMED_KEY = "powermise.welcomed";

/** Remembers that the person finished (or skipped) the welcome steps. */
export function markWelcomed() {
  try {
    localStorage.setItem(WELCOMED_KEY, "1");
  } catch {
    // Storage can be unavailable; the welcome page just shows again.
  }
}

/** Shows the welcome steps again on the next load. */
export function forgetWelcome() {
  try {
    localStorage.removeItem(WELCOMED_KEY);
  } catch {
    // Nothing was stored.
  }
}

export function hasBeenWelcomed(): boolean {
  try {
    return localStorage.getItem(WELCOMED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Where the last step's terminal was, so the app can open out of it. */
let opening: { box: DOMRect; ground: string } | null = null;

/** Grows the app's window out of Welcome's last terminal. */
export function openFromWelcome(window: HTMLElement) {
  const from = opening;
  opening = null;
  if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = window.getBoundingClientRect();
  const inset = [from.box.top - box.top, box.right - from.box.right, box.bottom - from.box.bottom, from.box.left - box.left]
    .map((side) => `${Math.max(0, side)}px`)
    .join(" ");
  const frame = window.parentElement!;
  frame.style.background = from.ground;
  const clear = () => void frame.style.removeProperty("background");
  window
    .animate([{ clipPath: `inset(${inset} round 14px)` }, { clipPath: "inset(0px round 0px)" }], {
      duration: 700,
      easing: "cubic-bezier(0.7, 0, 0.15, 1)",
    })
    .finished.then(clear, clear);
}

type Key = "mise" | "update" | "found" | "shell" | "import" | "github" | "ready" | `check:${string}`;
type Status = "start" | "working" | "done" | "problem";

interface Screen {
  say: string;
  title: string;
  ground: string;
  body: ReactNode;
  actions: ReactNode;
  /** The corner of the terminal: what's happening, or how it ended. */
  busy?: string;
  did?: string;
}

// Coral for what mise needs, amber for your shell, blue for what's optional,
// green for done. When something fails, the color drains out until it's fixed.
const CORAL = "#ff7f5e";
const AMBER = "#f5b83d";
const BLUE = "#86b8ff";
const GREEN = "#55cc80";
const STONE = "#cfc7bd";

const COMPUTER: Record<string, string> = { darwin: "Mac", win32: "PC" };
const DOCS = "https://mise.jdx.dev/installing-mise.html";
const POLICY = "check:powershell-policy";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const offline = (lines: string[]) =>
  lines.some((line) => /resolve host|could not connect|network|timed? ?out|internet|offline|0x80072/i.test(line));

/** What a computer needs from powermise, looked up when Welcome opens and
 *  after every change. */
interface Findings {
  /** The mise these are about; they're out of date once it changes. */
  misePath: string | null;
  info: MiseInfo | null;
  installers: InstallerOption[];
  shell: ShellSetup | null;
  imports: Awaited<ReturnType<typeof api.detectImports>>;
  checks: SystemCheck[];
  github: { signedIn: boolean; gh: boolean };
}

async function look(misePath: string | null): Promise<Findings> {
  const or = <T, F>(promise: Promise<T>, fallback: F) => promise.catch(() => fallback);
  const [info, installers, shell, imports, checks, github] = await Promise.all([
    misePath ? or(api.miseInfo(), null) : null,
    misePath ? [] : or(api.miseInstallers(), []),
    or(api.shellSetup(), null),
    or(api.detectImports(), []),
    or(api.systemChecks(), []),
    misePath ? or(api.githubStatus(), null) : null,
  ]);
  return {
    misePath,
    info,
    installers,
    shell,
    imports,
    checks,
    github: { signedIn: !!github?.token.token, gh: !!github?.ghSignedIn },
  };
}

/** First run: one step at a time, and only the ones this computer still
 *  needs. Each shows exactly what it will do before it does it. */
export function WelcomeView({ context }: { context: AppContext }) {
  const { env, mise, navigate } = context;
  const platform = env.hostTarget;
  const computer = COMPUTER[platform] ?? "computer";
  const pretty = (path: string) => prettyPath(path, homeFrom(env));
  const firstRun = !hasBeenWelcomed();

  const found = useAsync(() => look(env.misePath), [env.misePath, mise.revision]);
  const facts = found.data?.misePath === env.misePath ? found.data : undefined;
  const on = !!facts?.shell?.on || !!mise.doctor?.activated;
  const imports = facts && env.misePath ? pendingImports(context, facts.imports) : (facts?.imports ?? []);

  const [hadMise] = useState(!!env.misePath);
  const [installer, setInstaller] = useState(0);
  const [trail, setTrail] = useState<Key[]>([]);
  const [current, setCurrent] = useState<Key | null>(null);
  const [status, setStatus] = useState<Status>("start");
  const [output, setOutput] = useState<Partial<Record<Key, string[]>>>({});
  const [error, setError] = useState<string | null>(null);
  const [later, setLater] = useState<Partial<Record<Key, "skipped" | "running">>>({});
  const [copied, setCopied] = useState(false);
  /** Set while waiting for fresh findings to pick the next step. */
  const [choosing, setChoosing] = useState(true);
  const job = useRef<number | null>(null);
  /** Goes up whenever the step changes, so work left behind knows to stop. */
  const turn = useRef(0);
  const root = useRef<HTMLElement>(null);
  useEffect(() => () => void turn.current++, []);

  // What a step was about, kept once it's done and no longer reported.
  const kept = useRef<{ additions: ShellSetup["additions"]; checks: Record<string, SystemCheck> }>({ additions: [], checks: {} });
  if (facts?.shell?.additions.length) kept.current.additions = facts.shell.additions;
  for (const check of facts?.checks ?? []) if (!check.ok) kept.current.checks[check.id] = check;

  const failing = (facts?.checks ?? []).filter((check) => !check.ok && check.fix);
  const wanted: (Key | false)[] = !facts
    ? []
    : [
        !env.misePath && "mise",
        !!env.misePath && !!facts.info?.version && !facts.info.supported && "update",
        // PowerShell skips the profile the next step writes until this is on.
        failing.some((check) => `check:${check.id}` === POLICY) && !on && POLICY,
        !on && "shell",
        ...failing.map((check): Key => `check:${check.id}`).filter((key) => key !== POLICY),
        imports.length > 0 && "import",
        !!env.misePath && !facts.github.signedIn && facts.github.gh && "github",
      ];
  const upcoming = wanted.filter((key): key is Key => !!key && key !== current && !trail.includes(key));

  // The next step, once what's known is about the computer as it is now.
  useEffect(() => {
    if (!choosing || !facts) return;
    setChoosing(false);
    turn.current++;
    setStatus("start");
    setError(null);
    setCopied(false);
    const first = current === null;
    const next = upcoming[0] ?? "ready";
    if (current) setTrail((done) => [...done, current]);
    // mise was here first: say so, and what's left.
    setCurrent(first && hadMise && next !== "ready" && next !== "update" ? "found" : next);
  }, [choosing, facts]); // eslint-disable-line react-hooks/exhaustive-deps

  // mise installed by hand while this was open.
  useEffect(() => {
    if (current === "mise" && status === "start" && env.misePath) setChoosing(true);
  }, [current, status, env.misePath]);

  const next = useCallback(() => {
    turn.current++;
    setChoosing(true);
  }, []);
  const putOff = (why: "skipped" | "running") => {
    if (current) setLater((all) => ({ ...all, [current]: why }));
    next();
  };
  const finish = () => {
    const terminal = root.current?.querySelector(".term.now");
    if (firstRun && terminal) opening = { box: terminal.getBoundingClientRect(), ground: getComputedStyle(root.current!).backgroundColor };
    markWelcomed();
    void mise.reloadDoctor();
    navigate({ kind: "home" });
  };

  /** Runs a step: working, then done (a moment to see it) or a problem. */
  const carryOut = async (key: Key, work: (mine: () => boolean) => Promise<string | null | "cancelled">) => {
    const id = ++turn.current;
    const mine = () => turn.current === id;
    setStatus("working");
    setError(null);
    setOutput((all) => ({ ...all, [key]: [] }));
    setLater(({ [key]: _, ...rest }) => rest);
    const problem = await work(mine).catch((reason: Error) => reason.message);
    job.current = null;
    if (!mine()) return;
    if (problem === "cancelled") return setStatus("start");
    if (problem !== null) {
      setError(problem);
      return setStatus("problem");
    }
    setStatus("done");
    await wait(1500);
    if (mine()) next();
  };
  /** Runs `action`; null when it worked, or what went wrong. */
  const runAction = async (key: Key, action: MiseAction) => {
    const lines: string[] = [];
    const result = await runJob(
      action,
      (text) => {
        lines.push(text);
        setOutput((all) => ({ ...all, [key]: [...(all[key] ?? []), text] }));
      },
      (id) => (job.current = id),
    );
    if (result.cancelled) return "cancelled";
    return result.ok ? null : (result.error ?? (lines.length ? "" : "It stopped without saying why."));
  };
  const cancel = () => {
    if (job.current !== null) void api.cancel(job.current);
  };

  const step = (key: Key, action: MiseAction) => void carryOut(key, () => runAction(key, action));
  const install = (option: InstallerOption) =>
    void carryOut("mise", async () => {
      const problem = await runAction("mise", { kind: "installMise", installer: option.id });
      if (problem !== null) return problem;
      const { misePath } = await api.environment();
      return misePath ? null : "It finished, but powermise can’t find mise. Quit and reopen powermise to look again.";
    });
  const turnOn = () =>
    void carryOut("shell", async () => {
      // Looks again either way: with two files, one may have worked.
      try {
        await api.turnOnShell();
      } finally {
        found.reload();
        void mise.reloadDoctor();
      }
      return null;
    });
  /** Fixes that run elsewhere (Apple's window, your terminal) are watched
   *  until the check passes. */
  const fix = (check: SystemCheck) =>
    void carryOut(`check:${check.id}`, async (mine) => {
      const key: Key = `check:${check.id}`;
      const apple = check.id === "command-line-tools";
      const passes = async () => !!(await api.systemChecks()).find((entry) => entry.id === check.id)?.ok;
      if (check.fix!.terminal) await api.systemFixInTerminal(check.id);
      else {
        const problem = await runAction(key, { kind: "systemFix", id: check.id });
        if (problem !== null && !apple) return problem;
        if (!apple) return (await passes()) ? null : check.detail;
      }
      let seen = false;
      let gone = 0;
      while (mine()) {
        await wait(2500);
        if (await passes()) {
          void mise.reloadDoctor();
          return null;
        }
        if (!apple) continue;
        const open = await api.appleInstallerOpen();
        seen ||= open;
        gone = open ? 0 : gone + 1;
        if (seen && gone > 2) return "closed";
      }
      return null;
    });

  // Return presses the one main button.
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || document.activeElement !== document.body) return;
      root.current?.querySelector<HTMLButtonElement>(".welcome-actions .solid:not(:disabled)")?.click();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  const skip = <Plain onClick={() => putOff("skipped")}>Skip</Plain>;
  const copy = (text: string, label = "Copy") => (
    <Plain
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setCopied(true));
      }}
    >
      {copied ? "Copied" : label}
    </Plain>
  );

  const screen = (key: Key, state: Status, active: boolean): Screen => {
    const lines = output[key] ?? [];
    const log = <Log lines={lines} />;
    const wrong = state === "problem";
    const why = error && active ? <div>{error}</div> : null;
    const offlineNote = offline([...lines, error ?? ""]) && `This ${computer} looks offline.`;

    if (key === "mise") {
      const option = facts?.installers[installer] ?? facts?.installers[0];
      const other = facts?.installers.find((entry) => entry !== option);
      if (!option)
        return {
          say: "Welcome to powermise",
          title: "Install mise",
          ground: CORAL,
          body: (
            <>
              <div>powermise runs on mise, and it can’t install it for you here.</div>
              <Note>
                {platform === "win32"
                  ? "It needs winget or Scoop."
                  : "It needs curl. Install curl with your package manager, or mise by hand."}{" "}
                Come back to this window when mise is installed, and it carries on.
              </Note>
            </>
          ),
          actions: <Solid onClick={() => void api.openUrl(DOCS)}>How to Install mise</Solid>,
        };
      return {
        say: wrong ? "mise didn’t install" : "Welcome to powermise",
        title: "Install mise",
        ground: CORAL,
        busy: "Installing",
        did: "Installed",
        body: (
          <>
            <Command text={option.command} type={active && state === "start"} />
            {state === "start" && (
              <Note>
                {option.id === "script"
                  ? "powermise runs on mise. This is its official installer: it goes in ~/.local/bin, and needs no password."
                  : `powermise runs on mise. ${option.label} installs it, and updates it later.`}
              </Note>
            )}
            {log}
            {wrong && why}
            {wrong && <Note>{offlineNote ? `${offlineNote} Nothing was installed.` : "The lines above say why."}</Note>}
          </>
        ),
        actions: (
          <>
            {state === "working" && <Plain onClick={cancel}>Cancel</Plain>}
            {state !== "working" && state !== "done" && other && (
              <Plain onClick={() => setInstaller(facts!.installers.indexOf(other))}>Use {other.label}</Plain>
            )}
            <Main state={state} busy="Installing" next={next} onClick={() => install(option)}>
              Install mise
            </Main>
          </>
        ),
      };
    }

    if (key === "update") {
      const info = facts?.info;
      const updater = info?.updater;
      const manager = updater && updater.kind in MANAGER_UPDATE ? MANAGER_UPDATE[updater.kind as keyof typeof MANAGER_UPDATE] : null;
      const self = mise.doctor?.self_update_available !== false;
      const byHand = !self && !manager;
      return {
        say: wrong ? "mise didn’t update" : "mise needs an update",
        title: "Update mise",
        ground: CORAL,
        busy: "Updating",
        did: "Updated",
        body: (
          <>
            {state === "start" && (
              <Note>
                You have mise {info?.version?.split(" ")[0]}. powermise needs {info?.minimum} or newer.
              </Note>
            )}
            {byHand ? (
              <div className="selectable">
                {updater?.kind === "instructions" ? updater.message : "Update mise the same way you installed it, then check again."}
              </div>
            ) : (
              <Command text={self ? "mise self-update --yes" : manager!.command} type={active && state === "start"} />
            )}
            {log}
            {wrong && why}
            {wrong && <Note>{offlineNote ? `${offlineNote} ` : ""}The mise you have still works in your terminal.</Note>}
          </>
        ),
        actions: (
          <>
            {state === "working" && !byHand && <Plain onClick={cancel}>Cancel</Plain>}
            <Main
              state={state}
              busy={byHand ? "Checking" : "Updating"}
              next={next}
              onClick={() =>
                byHand
                  ? void carryOut("update", async () => {
                      const supported = (await api.miseInfo()).supported;
                      void mise.reloadDoctor();
                      return supported ? null : `This is still an older mise. powermise needs ${info?.minimum} or newer.`;
                    })
                  : step("update", { kind: self ? "selfUpdate" : "updateMiseWithManager" })
              }
            >
              {byHand ? "Check Again" : "Update mise"}
            </Main>
          </>
        ),
      };
    }

    if (key === "found")
      return {
        say: "You already have mise",
        title: `On this ${computer}`,
        ground: CORAL,
        body: <Facts facts={facts} on={on} pretty={pretty} imports={imports.length} />,
        actions: (
          <>
            <Plain onClick={finish}>Skip Setup</Plain>
            <Solid onClick={next}>{upcoming[0] === "shell" || upcoming[0] === POLICY ? "Turn It On" : "Continue"}</Solid>
          </>
        ),
      };

    if (key === "shell") {
      const setup = facts?.shell;
      const additions = setup?.additions.length ? setup.additions : kept.current.additions;
      const files = [...new Set(additions.map((entry) => pretty(entry.file)))];
      // A shell powermise won't edit: the command to run, or mise's guide.
      if (setup && !setup.on && !additions.length && state === "start") {
        const manual = activationCommand(setup.shell, platform, env.misePath);
        return {
          say: "Now switch it on",
          title: setup.shell,
          ground: AMBER,
          body: manual.unsupported ? (
            <Note>powermise doesn’t have steps for {setup.shell}. mise’s own guide covers more shells.</Note>
          ) : (
            <>
              <Note>
                Run this once in {manual.shell}, then open a new window. It adds mise to {manual.file}.
              </Note>
              <Command text={manual.command} />
            </>
          ),
          actions: (
            <>
              {manual.unsupported ? (
                <Plain onClick={() => void api.openUrl(SHELL_SETUP_URL)}>Open the Guide</Plain>
              ) : (
                copy(manual.command)
              )}
              <Solid onClick={copied || manual.unsupported ? next : () => putOff("skipped")}>
                {copied || manual.unsupported ? "Next" : "Do It Later"}
              </Solid>
            </>
          ),
        };
      }
      const tone = wrong ? "failed" : state === "done" || !active ? "added" : "will";
      return {
        say: wrong ? "That file is locked" : "Now switch it on",
        title: files.length === 1 ? files[0] : (setup?.shell ?? "Your terminal"),
        ground: AMBER,
        did: "Added",
        body: (
          <>
            {wrong && why}
            <Note>
              {wrong
                ? `powermise can’t write to this file. Paste the line in yourself, or unlock the file and try again.${
                    platform === "win32" ? " Windows Security’s Controlled folder access can cause this." : ""
                  }`
                : `So ${setup?.shell ?? "your terminal"} switches versions as you change folders. What’s already in ${
                    files.length > 1 ? "these files" : "this file"
                  } stays as it is.`}
            </Note>
            {additions.map((entry) => (
              <Fragment key={entry.file + entry.line}>
                {files.length > 1 && <div className="term-file">{pretty(entry.file)}</div>}
                <mark className={tone}>
                  <span>{entry.line}</span>
                  <em>{tone === "will" ? "powermise adds this" : tone === "added" ? "Added" : "Not added"}</em>
                </mark>
              </Fragment>
            ))}
          </>
        ),
        actions: (
          <>
            {state !== "done" && copy(additions.map((entry) => entry.line).join("\n"))}
            {state !== "done" && skip}
            <Main state={state} busy="Adding" next={next} onClick={turnOn}>
              {additions.length > 1 ? "Add These Lines" : "Add This Line"}
            </Main>
          </>
        ),
      };
    }

    if (key.startsWith("check:")) {
      const check = kept.current.checks[key.slice(6)];
      const words = CHECKS[check?.id ?? ""] ?? CHECKS.other;
      const waits = check?.id === "command-line-tools" || !!check?.fix?.terminal;
      return {
        say: wrong ? words.wrong : words.say,
        title: check?.title ?? words.title,
        ground: key === POLICY ? AMBER : CORAL,
        busy: waits ? "Waiting" : words.busy,
        did: words.did,
        body: (
          <>
            {check?.fix && <Command text={check.fix.command} type={active && state === "start"} />}
            {state === "start" && <Note>{words.note}</Note>}
            {log}
            {state === "working" && waits && <Note>{words.waiting}</Note>}
            {wrong && error !== "closed" && why}
            {wrong && <Note>{offlineNote || words.problem}</Note>}
          </>
        ),
        actions: (
          <>
            {state === "working" && waits && <Plain onClick={() => putOff("running")}>Carry On</Plain>}
            {state !== "working" && state !== "done" && skip}
            <Main state={state} busy={waits ? "Waiting" : words.busy} next={next} onClick={() => check && fix(check)}>
              {words.verb}
            </Main>
          </>
        ),
      };
    }

    if (key === "import") {
      const picks = imports.map((entry) => {
        const todo = importTodo(context, entry);
        return { entry, makeDefault: todo.offerDefault && !todo.wouldDowngrade };
      });
      const defaults = picks.filter((pick) => pick.makeDefault).map(({ entry }) => `${entry.tool} ${entry.defaultVersion}`);
      return {
        say: wrong ? "Not all of it came over" : "Keep what you have",
        title: "Versions you already installed · Optional",
        ground: BLUE,
        busy: "Bringing over",
        did: "All here",
        body: (
          <>
            {state === "start" &&
              picks.map(({ entry }) => (
                <div className="term-row" key={entry.source + entry.tool}>
                  <span>{entry.tool}</span>
                  <span>
                    {entry.versions.map((version) => version.version).join(", ")} <small>from {entry.source}</small>
                  </span>
                </div>
              ))}
            {state === "start" && (
              <Note>
                mise uses these as they are, without downloading them again.
                {defaults.length > 0 && ` Your defaults stay your defaults: ${defaults.join(", ")}.`}
              </Note>
            )}
            {log}
            {wrong && why}
            {wrong && <Note>Everything still works where it was. You can pick one at a time in Import.</Note>}
          </>
        ),
        actions: (
          <>
            {state === "working" && <Plain onClick={cancel}>Cancel</Plain>}
            {state !== "working" && state !== "done" && skip}
            <Main
              state={state}
              busy="Bringing over"
              next={next}
              onClick={() =>
                step("import", {
                  kind: "applyImport",
                  versions: picks.map(({ entry, makeDefault }) => [entry.source, entry.tool, makeDefault]),
                  tools: [],
                  packages: [],
                })
              }
            >
              Bring Them Over
            </Main>
          </>
        ),
      };
    }

    if (key === "github")
      return {
        say: wrong ? "That didn’t take" : "Skip the download limits",
        title: "GitHub sign-in · Optional",
        ground: BLUE,
        busy: "Setting up",
        did: "Signed in",
        body: (
          <>
            <Command text={'mise settings set github.credential_command "gh auth token"'} type={active && state === "start"} />
            {!wrong && <Note>Uses your GitHub CLI login when mise downloads. The token stays there.</Note>}
            {log}
            {wrong && why}
            {wrong && <Note>mise works without this. Health has the other ways to sign in.</Note>}
          </>
        ),
        actions: (
          <>
            {state !== "working" && state !== "done" && skip}
            <Main
              state={state}
              busy="Setting up"
              next={next}
              onClick={() => step("github", { kind: "setSetting", key: "github.credential_command", value: "gh auth token" })}
            >
              Use My gh Login
            </Main>
          </>
        ),
      };

    // The last step: everything's on, or what's left for later.
    const open = <Solid onClick={finish}>{firstRun ? "Open powermise" : "Go to Home"}</Solid>;
    const left = (Object.entries(later) as [Key, "skipped" | "running"][]).filter(([key]) => key === "shell" || key.startsWith("check:"));
    if (left.length)
      return {
        say: "Finish up anytime",
        title: "Waiting for you in Health",
        ground: GREEN,
        body: (
          <>
            <Fact ok name="mise">
              ready to use in powermise
            </Fact>
            {left.map(([key, why]) => (
              <Fact ok={false} name={key === "shell" ? "Your terminal" : (kept.current.checks[key.slice(6)]?.title ?? "")} key={key}>
                {why === "running" ? "still installing" : key === "shell" ? "turn mise on to switch versions there" : CHECKS[key.slice(6)]?.left}
              </Fact>
            ))}
          </>
        ),
        actions: open,
      };
    if (hadMise && !trail.some((key) => key !== "found"))
      return {
        say: "You’re already set",
        title: `On this ${computer}`,
        ground: GREEN,
        body: <Facts facts={facts} on={on} pretty={pretty} imports={0} />,
        actions: open,
      };
    return {
      say: "Every project, its own tools",
      title: "How it works",
      ground: GREEN,
      body: active && (
        <>
          <Demo />
          {trail.includes("shell") && <Note>Open a new terminal window to try it. The ones already open don’t know mise yet.</Note>}
        </>
      ),
      actions: open,
    };
  };

  // Still looking: the first screen, without a guess about what's missing.
  if (!current)
    return (
      <section className="welcome-bold" ref={root} style={{ "--ground": CORAL } as CSSProperties}>
        <DotHat className="welcome-hat" />
        <header>
          <h1>Welcome to powermise</h1>
        </header>
        <div className="welcome-strip">
          <div className="term now">
            <div className="term-title">
              <span>On this {computer}</span>
              <em role="status">
                <Loader2 size={13} className="spin" /> Looking around…
              </em>
            </div>
          </div>
        </div>
      </section>
    );

  const now = screen(current, status, true);
  const keys: Key[] = [...trail, current, ...upcoming, ...(current === "ready" ? [] : (["ready"] as Key[]))];
  return (
    <section
      className="welcome-bold"
      ref={root}
      data-status={status}
      style={{ "--ground": status === "problem" ? STONE : now.ground, "--stage": trail.length } as CSSProperties}
    >
      <DotHat className="welcome-hat" />
      <header>
        <h1 key={now.say} aria-live="polite">
          {now.say}
        </h1>
        <div className="welcome-actions" key={current}>
          {now.actions}
        </div>
      </header>
      <div className="welcome-strip">
        {keys.map((key, index) => {
          const active = key === current;
          const past = index < trail.length;
          const shown = active ? now : screen(key, past ? "done" : "start", false);
          return (
            <div className={`term${active ? " now" : ""}`} key={key} inert={!active}>
              <div className="term-title">
                <span>{shown.title}</span>
                {active && status !== "start" ? (
                  <em className={status} role="status">
                    {status === "working" && (
                      <>
                        <Loader2 size={13} className="spin" /> {shown.busy ?? "Working"}…
                      </>
                    )}
                    {status === "done" && (
                      <>
                        <Check size={14} /> {shown.did}
                      </>
                    )}
                    {status === "problem" && "Didn’t finish"}
                  </em>
                ) : (
                  past && shown.did && <em className={later[key] ? "" : "done"}>{later[key] ? "Later" : shown.did}</em>
                )}
              </div>
              {(active || past) && <div className="term-body">{shown.body}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** What each developer basic is for, and what the system will ask. */
const CHECKS: Record<
  string,
  { say: string; wrong: string; title: string; note: string; waiting: string; problem: string; verb: string; busy: string; did: string; left: string }
> = {
  "command-line-tools": {
    say: "Get git and friends",
    wrong: "Apple didn’t finish",
    title: "Apple’s Command Line Tools",
    note: "Gives you git, and what some tools need to compile. Apple’s own window opens and asks before it installs.",
    waiting: "Finish in Apple’s window. It can take a few minutes, and you don’t have to wait here.",
    problem: "Apple’s window closed before the tools were installed. mise works without them, but git doesn’t.",
    verb: "Install",
    busy: "Waiting",
    did: "Installed",
    left: "needed for git",
  },
  "build-tools": {
    say: "Get the build tools",
    wrong: "That didn’t install",
    title: "Build tools",
    note: "Some tools compile when they install. This opens in your terminal, because Linux asks for your password there. powermise never sees it.",
    waiting: "Finish in the terminal window that opened. You don’t have to wait here.",
    problem: "mise works without these, but tools that compile won’t install.",
    verb: "Open Terminal",
    busy: "Waiting",
    did: "Installed",
    left: "needed for tools that compile",
  },
  git: {
    say: "Get git",
    wrong: "git didn’t install",
    title: "Git for Windows",
    note: "Some tools and agent plugins come from Git repositories. Windows may ask you to allow the installer.",
    waiting: "",
    problem: "mise works without git, but tools that come from Git repositories won’t install.",
    verb: "Install git",
    busy: "Installing",
    did: "Installed",
    left: "needed for tools from Git repositories",
  },
  "powershell-policy": {
    say: "Let PowerShell load mise",
    wrong: "Windows said no",
    title: "PowerShell script policy",
    note: "Windows blocks PowerShell’s startup file by default, and that’s where mise turns on. This allows your own scripts, for your account only. No administrator needed.",
    waiting: "",
    problem: "Your organization may manage this setting. mise still works inside powermise.",
    verb: "Allow My Scripts",
    busy: "Allowing",
    did: "Allowed",
    left: "PowerShell won’t load mise until you allow its startup file",
  },
  other: {
    say: "One more thing",
    wrong: "That didn’t work",
    title: "Developer basics",
    note: "",
    waiting: "",
    problem: "mise works without this.",
    verb: "Fix It",
    busy: "Working",
    did: "Done",
    left: "see Health",
  },
};

const Plain = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button className="plain" onClick={onClick}>
    {children}
  </button>
);
const Solid = ({ onClick, children, disabled }: { onClick?: () => void; children: ReactNode; disabled?: boolean }) => (
  <button className="solid" onClick={onClick} disabled={disabled}>
    {children}
  </button>
);
/** The step's one main button, through its states. */
function Main({ state, busy, next, onClick, children }: { state: Status; busy: string; next: () => void; onClick: () => void; children: ReactNode }) {
  if (state === "working") return <Solid disabled>{busy}…</Solid>;
  if (state === "done") return <Solid onClick={next}>Next</Solid>;
  return <Solid onClick={onClick}>{state === "problem" ? "Try Again" : children}</Solid>;
}

const Note = ({ children }: { children: ReactNode }) => <p className="term-note">{children}</p>;

function Fact({ ok, name, children }: { ok: boolean; name: string; children: ReactNode }) {
  return (
    <div className="term-row">
      <span>
        <b className={ok ? "yes" : "no"} aria-label={ok ? "Ready" : "To do"}>
          {ok ? "✓" : "○"}
        </b>{" "}
        {name}
      </span>
      <small>{children}</small>
    </div>
  );
}

/** What's already on this computer, and what isn't. */
function Facts({ facts, on, pretty, imports }: { facts?: Findings; on: boolean; pretty: (path: string) => string; imports: number }) {
  if (!facts) return null;
  return (
    <>
      <Fact ok name="mise">
        {facts.info?.version?.split(" ")[0]}, {facts.misePath && pretty(facts.misePath)}
      </Fact>
      <Fact ok={on} name="Your terminal">
        {on ? "mise is on" : `mise isn’t on${facts.shell?.shell ? ` in ${facts.shell.shell}` : ""} yet`}
      </Fact>
      {facts.checks.map((check) => (
        <Fact ok={check.ok} name={check.title} key={check.id}>
          {check.ok ? "ready" : (CHECKS[check.id]?.left ?? "missing")}
        </Fact>
      ))}
      {imports > 0 && (
        <Fact ok={false} name="Other versions">
          installed by another version manager
        </Fact>
      )}
      {(facts.github.signedIn || facts.github.gh) && (
        <Fact ok={facts.github.signedIn} name="GitHub">
          {facts.github.signedIn ? "downloads signed in" : "downloads aren’t signed in (optional)"}
        </Fact>
      )}
    </>
  );
}

/** A command line, typed out the first time it shows. */
function Command({ text, where = "~", type = false }: { text: string; where?: string; type?: boolean }) {
  const [shown, setShown] = useState(type && !matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : text.length);
  useEffect(() => {
    if (!type || matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(text.length);
    setShown(0);
    let letters = 0;
    let timer: ReturnType<typeof setInterval>;
    // Lets the terminal arrive before anything types.
    const start = setTimeout(() => {
      timer = setInterval(() => {
        setShown(++letters);
        if (letters >= text.length) clearInterval(timer);
      }, 22);
    }, 420);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
    };
  }, [text, type]);
  return (
    <div className="term-command selectable">
      <i>{where}</i> <b aria-hidden>❯</b> <span aria-label={text}>{text.slice(0, shown)}</span>
      {type && <u aria-hidden />}
    </div>
  );
}

/** A command's output, scrolled to the newest line. */
function Log({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const body = ref.current?.closest(".term-body");
    body?.scrollTo({ top: body.scrollHeight });
  }, [lines.length]);
  if (!lines.length) return null;
  return (
    <div ref={ref} className="term-log selectable" aria-live="polite">
      {lines.slice(-200).join("\n")}
    </div>
  );
}

const DEMO: [where: string, command: string, result?: string][] = [
  ["~", "cd web-app"],
  ["~/web-app", "node --version", "v22.20.0"],
  ["~/web-app", "cd ../api"],
  ["~/api", "node --version", "v20.11.1"],
];
/** Two folders, two versions of Node.js. An illustration, not your files. */
function Demo() {
  const [step, setStep] = useState(matchMedia("(prefers-reduced-motion: reduce)").matches ? DEMO.length : 1);
  useEffect(() => {
    if (step >= DEMO.length) return;
    const timer = setTimeout(() => setStep(step + 1), 420 + DEMO[step - 1][1].length * 22 + 450);
    return () => clearTimeout(timer);
  }, [step]);
  return (
    <>
      {DEMO.slice(0, step).map(([where, command, result], index) => (
        <Fragment key={index}>
          <Command where={where} text={command} type={index === step - 1} />
          {result && (index < step - 1 || step === DEMO.length) && <div className={index === step - 1 ? "term-late" : undefined}>{result}</div>}
        </Fragment>
      ))}
    </>
  );
}
