// Demo projects for the browser stub: a trusted web app with tasks and env
// vars, and an untrusted infra repo whose hooks need reviewing before trust.
import type {
  ConfigPreview,
  EnvVarView,
  MiseAction,
  ProjectEntry,
  ProjectOverview,
  Task,
  TaskDetails,
  TaskHistory,
  ToolInventory,
} from "../api";

const HOME = "/Users/demo";
const GLOBAL = `${HOME}/.config/mise/config.toml`;

interface DemoProject {
  path: string;
  trusted: boolean;
  tools: { name: string; requested: string; version: string; installed: boolean }[];
  env: EnvVarView[];
  tasks: (Task & { details: TaskDetails })[];
  preview: ConfigPreview;
  lastOpenedAt: number;
}

function task(
  project: string,
  name: string,
  description: string,
  run: string,
  extra: Partial<TaskDetails> = {},
  more: Partial<Pick<Task, "tags" | "history">> = {},
): Task & { details: TaskDetails } {
  return {
    name,
    description,
    aliases: [],
    source: `${project}/mise.toml`,
    dir: project,
    hide: false,
    run: [run],
    depends: extra.depends ?? [],
    interactive: false,
    sources: name === "test" || name === "build" ? ["src/**/*.ts"] : [],
    tags: [],
    history: null,
    ...more,
    details: { name, description, run: [run], depends: [], args: [], flags: [], ...extra },
  };
}

/** A run history whose last run was `hours` ago. */
function ran(runs: number, failures: number, ms: number, last_status: string, hours: number): TaskHistory {
  const last_started_at = new Date(Date.now() - hours * 3_600_000).toISOString();
  return { runs, failures, median_ms: ms, last_ms: ms, last_status, last_started_at };
}

const WEB = `${HOME}/code/web-app`;
const INFRA = `${HOME}/code/infra`;

const projects: DemoProject[] = [
  {
    path: WEB,
    trusted: true,
    lastOpenedAt: Date.now() - 60_000,
    tools: [
      { name: "node", requested: "22", version: "22.20.0", installed: true },
      { name: "pnpm", requested: "10", version: "10.18.2", installed: true },
      { name: "python", requested: "3.12", version: "3.12.12", installed: false },
    ],
    env: [
      { name: "NODE_ENV", value: "development", source: `${WEB}/mise.toml`, secret: false },
      { name: "PORT", value: "5173", source: `${WEB}/mise.toml`, secret: false },
      { name: "DATABASE_URL", value: "postgres://localhost/web_dev", source: `${WEB}/mise.local.toml`, secret: false },
      { name: "STRIPE_SECRET_KEY", value: "sk_test_51Demo…", source: `${WEB}/mise.local.toml`, secret: true },
    ],
    tasks: [
      task(WEB, "dev", "Start the dev server with hot reload", "pnpm vite", {}, { history: ran(14, 0, 5_400_000, "cancelled", 3) }),
      task(WEB, "test", "Run the test suite", "pnpm vitest run", {
        flags: [
          { name: "watch", usage: "--watch", help: "Re-run when files change", required: false, takesValue: false, choices: [], default: null },
          { name: "filter", usage: "--filter <pattern>", help: "Only tests whose name matches", required: false, takesValue: true, choices: [], default: null },
        ],
      }, { tags: ["ci"], history: ran(41, 3, 12_400, "ok", 0.4) }),
      task(WEB, "build", "Build for production", "pnpm vite build", {}, { tags: ["ci"], history: ran(23, 1, 34_800, "failed", 26) }),
      task(WEB, "deploy", "Deploy to an environment", "./scripts/deploy.sh {{arg(name='env')}}", {
        depends: ["build"],
        args: [
          { name: "env", usage: "<env>", help: "Where to deploy", required: true, takesValue: true, choices: ["staging", "production"], default: null },
        ],
        flags: [
          { name: "dry-run", usage: "--dry-run", help: "Show what would change without deploying", required: false, takesValue: false, choices: [], default: null },
        ],
      }, { tags: ["release"], history: ran(6, 0, 95_000, "ok", 75) }),
    ],
    preview: { path: `${WEB}/mise.toml`, tools: [], envNames: [], envDirectives: [], hooks: [], tasks: [], parseError: null },
  },
  {
    path: INFRA,
    trusted: false,
    lastOpenedAt: Date.now() - 3_600_000,
    tools: [
      { name: "terraform", requested: "1.13", version: "1.13.4", installed: false },
      { name: "awscli", requested: "2", version: "2.31.0", installed: false },
    ],
    env: [
      { name: "AWS_PROFILE", value: "infra-admin", source: `${INFRA}/mise.toml`, secret: false },
      { name: "TF_VAR_region", value: "us-east-1", source: `${INFRA}/mise.toml`, secret: false },
    ],
    tasks: [
      task(INFRA, "plan", "Preview infrastructure changes", "terraform plan"),
      task(INFRA, "apply", "Apply infrastructure changes", "terraform apply"),
    ],
    preview: {
      path: `${INFRA}/mise.toml`,
      tools: [
        ["terraform", "1.13"],
        ["awscli", "2"],
      ],
      envNames: ["AWS_PROFILE", "TF_VAR_region"],
      envDirectives: ["_.file = .env", "_.source = ./scripts/aws-login.sh"],
      hooks: [
        ["enter", "./scripts/check-vpn.sh"],
        ["postinstall", "terraform init"],
      ],
      tasks: [
        ["plan", "terraform plan"],
        ["apply", "terraform apply"],
      ],
      parseError: null,
    },
  },
];

/** Tools whose idiomatic version files mise reads (the demo's setting). */
const idiomaticEnabled = new Set<string>();
export function enableIdiomatic(tool: string) {
  idiomaticEnabled.add(tool);
}
let webLockStale = true;
const webVars = [
  { name: "region", value: "us-east-1" as string | null, source: `~/code/web-app/mise.toml`, saved: false, settable: false, prompt: null as string | null, required: false },
  { name: "api_url", value: "http://localhost:4000" as string | null, source: `~/code/web-app/mise.toml`, saved: false, settable: true, prompt: "Which API should the app talk to?" as string | null, required: false },
  { name: "deploy_token_name", value: null as string | null, source: `~/code/web-app/mise.toml`, saved: false, settable: true, prompt: "Name of your deploy token" as string | null, required: true },
];

const find = (path: string) => projects.find((project) => project.path === path);
const nameOf = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

function entry(project: DemoProject): ProjectEntry {
  return { path: project.path, name: nameOf(project.path), exists: true, lastOpenedAt: project.lastOpenedAt };
}

function overview(path: string, environment: string | null): ProjectOverview {
  const project = find(path);
  if (!project) throw new Error(`${path} no longer exists`);
  project.lastOpenedAt = Date.now();
  const isWeb = path === WEB;
  const environments = isWeb ? ["production", "staging"] : [];
  const env = environments.includes(environment ?? "") ? environment : null;
  const base = {
    path,
    name: nameOf(path),
    trust: { path, trusted: project.trusted },
    problems: [],
    environments,
    environment: env,
    idiomatic: isWeb
      ? [
          { file: ".nvmrc", tool: "node", version: "22", enabled: idiomaticEnabled.has("node"), disabledFile: false, disabledFiles: [] },
          { file: "package.json", tool: "bun", version: "1.3.14", enabled: idiomaticEnabled.has("bun"), disabledFile: false, disabledFiles: [] },
        ]
      : [],
    lockfile: isWeb
      ? {
          path: `${WEB}/mise.lock`,
          changes: webLockStale
            ? [{ name: "pnpm", backend: "aqua:pnpm/pnpm", lockfile: "~/code/web-app/mise.lock", old_versions: ["10.17.1"], new_versions: ["10.18.2"] }]
            : [],
        }
      : null,
    vars: isWeb ? webVars.map((entry) => ({ ...entry })) : null,
    isGitRepo: isWeb,
    secrets: null,
  };
  if (!project.trusted) {
    return { ...base, previews: [project.preview], tools: null, configFiles: null, tasks: null, env: null };
  }
  const tools: ToolInventory = {};
  for (const tool of project.tools) {
    tools[tool.name] = [
      {
        version: tool.version,
        requested_version: tool.requested,
        install_path: `${HOME}/.local/share/mise/installs/${tool.name}/${tool.version}`,
        source: { type: "mise.toml", path: `${path}/mise.toml` },
        installed: tool.installed,
        active: tool.installed,
      },
    ];
  }
  tools.jq = [
    {
      version: "1.7.1",
      requested_version: "1.7.1",
      install_path: `${HOME}/.local/share/mise/installs/jq/1.7.1`,
      source: { type: "mise.toml", path: GLOBAL },
      installed: true,
      active: true,
    },
  ];
  return {
    ...base,
    previews: [],
    tools,
    configFiles: [
      { path: `${path}/mise.local.toml`, tools: [] },
      { path: `${path}/mise.toml`, tools: project.tools.map((tool) => tool.name) },
      { path: GLOBAL, tools: ["jq"] },
    ],
    tasks: project.tasks.map(({ details: _details, ...rest }) => rest),
    env: env
      ? project.env.map((entry) =>
          entry.name === "NODE_ENV" ? { ...entry, value: env, source: `${path}/mise.${env}.toml` } : entry,
        )
      : project.env,
  };
}

const fileFlag = (project: string, file: string | null) =>
  file ? ` --file ${file.startsWith(project + "/") ? file.slice(project.length + 1) : file}` : "";

export function describeProjectAction(action: MiseAction): string | undefined {
  const at = (path: string) => `cd ${path.replace(HOME, "~")} && `;
  switch (action.kind) {
    case "installProject":
      return `${at(action.project)}mise install`;
    case "trustProject":
      return `${at(action.project)}mise trust`;
    case "runTask":
      return `${at(action.project)}mise run ${action.task}${action.args.length ? ` -- ${action.args.join(" ")}` : ""}`;
    case "useInProject":
      return `${at(action.project)}mise use ${action.tool}@${action.version}`;
    case "setEnv":
      return `${at(action.project)}mise set${fileFlag(action.project, action.file)} ${action.key}=•••`;
    case "unsetEnv":
      return `${at(action.project)}mise unset${fileFlag(action.project, action.file)} ${action.key}`;
    case "lock":
      return `${at(action.project)}mise lock`;
    case "configSet":
      return `${at(action.project)}mise config set${fileFlag(action.project, action.file)}${action.valueType ? ` --type ${action.valueType}` : ""} ${action.key} ${action.value}`;
    case "generate":
      return `${at(action.project)}mise generate ${action.generator} --write${action.task ? ` --task ${action.task}` : ""}`;
    case "watch":
      return `${at(action.project)}mise watch ${action.task}`;
    case "setVar":
      return `${at(action.project)}mise vars ${action.name}=${action.value}`;
    case "unsetVar":
      return `${at(action.project)}mise vars unset ${action.name}`;
    case "formatConfig":
      return `${at(action.project)}mise fmt`;
    default:
      return undefined;
  }
}

/** Applies a project action to the demo state; returns the output lines. */
export function performProjectAction(action: MiseAction): string[] | undefined {
  if (!("project" in action)) return undefined;
  const project = find(action.project);
  if (!project) return [`mise ERROR ${action.project} not found`];
  switch (action.kind) {
    case "installProject": {
      const missing = project.tools.filter((tool) => !tool.installed);
      missing.forEach((tool) => (tool.installed = true));
      return missing.length
        ? missing.flatMap((tool) => [
            `mise ${tool.name}@${tool.version}  download`,
            `mise ${tool.name}@${tool.version}  ✓ installed`,
          ])
        : ["mise all tools are installed"];
    }
    case "trustProject":
      project.trusted = true;
      return [`mise trusted ${action.project.replace(HOME, "~")}`];
    case "runTask": {
      const definition = project.tasks.find((entry) => entry.name === action.task);
      if (definition) {
        const { runs = 0, failures = 0, median_ms = 1_800 } = definition.history ?? {};
        definition.history = ran(runs + 1, failures, median_ms ?? 1_800, "ok", 0);
      }
      const command = definition?.run[0] ?? action.task;
      const lines = [`[${action.task}] $ ${command}${action.args.length ? " " + action.args.join(" ") : ""}`];
      if (action.task === "test") lines.push(" ✓ src/app.test.ts (12 tests)", " ✓ src/api.test.ts (8 tests)", "Test Files  2 passed", "Tests  20 passed");
      else if (action.task === "build") lines.push("vite v7.1.12 building for production…", "✓ 214 modules transformed.", "dist/index.html  0.46 kB", "✓ built in 1.84s");
      else if (action.task === "deploy") lines.push(`Deploying to ${action.args.find((arg) => !arg.startsWith("-")) ?? "staging"}${action.args.includes("--dry-run") ? " (dry run)" : ""}…`, "✓ 3 services updated");
      else lines.push("  VITE v7.1.12  ready in 312 ms", "  ➜  Local:   http://localhost:5173/");
      return lines;
    }
    case "useInProject":
      project.tools.push({ name: action.tool, requested: action.version, version: action.version, installed: true });
      return [`mise ${action.tool}@${action.version}  ✓ installed`, `mise ${project.path.replace(HOME, "~")}/mise.toml tools: ${action.tool}@${action.version}`];
    case "setEnv":
      project.env = [
        ...project.env.filter((entry) => entry.name !== action.key),
        { name: action.key, value: action.value, source: action.file ?? `${project.path}/mise.toml`, secret: /SECRET|TOKEN|PASSWORD|_KEY$/i.test(action.key) },
      ];
      return [`mise ${project.path.replace(HOME, "~")}/mise.toml env: ${action.key}`];
    case "unsetEnv":
      project.env = project.env.filter((entry) => entry.name !== action.key);
      return [`mise ${project.path.replace(HOME, "~")}/mise.toml removed env: ${action.key}`];
    case "lock":
      webLockStale = false;
      return ["mise pnpm@10.18.2  locked", "mise updated ~/code/web-app/mise.lock"];
    case "configSet":
      return [];
    case "formatConfig":
      return ["mise formatted ~/code/web-app/mise.toml"];
    case "generate":
      return [`mise wrote ${action.generator === "github-action" ? ".github/workflows/ci.yml" : action.generator === "devcontainer" ? ".devcontainer/devcontainer.json" : ".git/hooks/pre-commit"}`];
    case "watch":
      return [
        `[watch] watching src/**/*.ts`,
        `[${action.task}] $ pnpm vitest run`,
        " ✓ src/app.test.ts (12 tests)",
        "[watch] src/app.ts changed",
        `[${action.task}] $ pnpm vitest run`,
        " ✓ src/app.test.ts (12 tests)",
      ];
    case "setVar": {
      const existing = webVars.find((entry) => entry.name === action.name);
      if (existing) Object.assign(existing, { value: action.value, saved: true, source: "~/.local/state/mise/vars.toml" });
      return [];
    }
    case "unsetVar": {
      const existing = webVars.find((entry) => entry.name === action.name);
      if (existing) Object.assign(existing, { value: existing.name === "api_url" ? "http://localhost:4000" : null, saved: false, source: "~/code/web-app/mise.toml" });
      return [];
    }
    default:
      return undefined;
  }
}

const NOT_MINE = Symbol("not mine");

export function projectsMissingTools() {
  return projects
    .filter((project) => project.trusted)
    .map((project) => ({
      path: project.path,
      name: project.path.split("/").pop() ?? project.path,
      tools: project.tools.filter((tool) => !tool.installed).map((tool) => tool.name),
    }))
    .filter((project) => project.tools.length > 0);
}

export function demoProjects(command: string, args: Record<string, unknown>): unknown {
  switch (command) {
    case "list_projects":
      return [...projects].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).map(entry);
    case "add_project": {
      // No folder picker in a browser: add a third demo project.
      const path = (args.path as string | null) ?? `${HOME}/code/cli-tool`;
      if (!find(path)) {
        projects.push({
          path,
          trusted: true,
          lastOpenedAt: Date.now(),
          tools: [{ name: "rust", requested: "1.91", version: "1.91.0", installed: true }],
          env: [],
          tasks: [task(path, "test", "Run cargo tests", "cargo test")],
          preview: { path: `${path}/mise.toml`, tools: [], envNames: [], envDirectives: [], hooks: [], tasks: [], parseError: null },
        });
      }
      return entry(find(path)!);
    }
    case "forget_project": {
      const index = projects.findIndex((project) => project.path === args.path);
      if (index >= 0) projects.splice(index, 1);
      return undefined;
    }
    case "project_overview":
      return overview(args.path as string, (args.environment as string | null) ?? null);
    case "generate_preview":
      return args.generator === "github-action"
        ? `name: ${args.task ?? "ci"}\non:\n  push:\n  pull_request:\njobs:\n  ${args.task ?? "ci"}:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: jdx/mise-action@v3\n      - run: mise run ${args.task ?? "test"}\n`
        : args.generator === "devcontainer"
          ? `{\n  "name": "mise",\n  "image": "mcr.microsoft.com/devcontainers/base:ubuntu",\n  "features": {\n    "ghcr.io/devcontainers-extra/features/mise:1": {}\n  }\n}\n`
          : `#!/bin/sh\nmise run ${args.task ?? "pre-commit"}\n`;
    case "open_terminal":
      return undefined;
    case "task_details": {
      const details = find(args.path as string)?.tasks.find((entry) => entry.name === args.task)?.details;
      if (!details) throw new Error(`task ${args.task} not found`);
      return details;
    }
    default:
      return NOT_MINE;
  }
}

export const NOT_A_PROJECT_COMMAND = NOT_MINE;
