// Writes apps/desktop/src/data/logos.ts: the logos the app shows beside tools,
// AI agents, and MCP servers, from Simple Icons. The marks belong to their
// owners, and some icons carry a license of their own: ones that forbid
// commercial use or changes are refused, and ones that ask for credit are
// listed in the README ("Logos").
//
//   bun scripts/tool-logos.ts
//
// A tool gets a logo only when Simple Icons has the same project's: names
// clash (its `delta` is the airline), so each one is listed by hand after
// checking where the icon comes from. Everything else shows its letters.
import * as simpleIcons from "../apps/desktop/node_modules/simple-icons";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** Same name in both places. */
const SAME = `1password 7zip android ansible arduino argo aspire basecamp bat bazel biome bitwarden black blender bun caddy
circleci claude clickhouse clojure cmake cline codefresh coder conan consul cookiecutter crystal cursor curl dapr dart
deno docker dotnet drone duckdb dvc elasticsearch elixir elm erlang etcd ffmpeg figma firebase flutter flyway git github gitlab
gleam go gradle graphite haxe helix helm hugo infracost julia just k3s k6 kotlin lefthook linear linkerd liquibase lua luau mdbook
minio mongodb mpv mysql neo4j neon neovim newrelic nim nomad notion npm nushell odin ollama openbao opencode opentofu packer pandoc
pdm perl php pi pipx pnpm pocketbase podman poetry posthog prek prettier pulumi purescript python quarkus quicktype qwen racket
railway rancher rclone redis ruby ruff rust rye scala scaleway semver sentry serverless skaffold snyk solidity sqlite sst
starship stripe sui supabase svgo swift syncthing talos task tekton temporal terraform tmux transifex trivy turso ty typescript
eslint typst uv v vault vercel vim vultr wasmer yarn zapier zig zola atlassian pytest`.split(/\s+/);

/** Known here by another name: `id: Simple Icons slug`. */
const OTHER: Record<string, string> = {
  node: "nodedotjs",
  java: "openjdk",
  maven: "apachemaven",
  gh: "github",
  "github-cli": "github",
  glab: "gitlab",
  kubectl: "kubernetes",
  minikube: "kubernetes",
  gcloud: "googlecloud",
  postgres: "postgresql",
  cockroach: "cockroachlabs",
  argocd: "argo",
  istioctl: "istio",
  wrangler: "cloudflare",
  doctl: "digitalocean",
  fly: "flydotio",
  flyctl: "flydotio",
  "docker-cli": "docker",
  "docker-compose": "docker",
  "android-cli": "android",
  "android-sdk": "android",
  "arduino-cli": "arduino",
  "1password-cli": "1password",
  "circleci-cli": "circleci",
  "cilium-cli": "cilium",
  "databricks-cli": "databricks",
  "dependency-check": "dependencycheck",
  "git-lfs": "gitlfs",
  "hasura-cli": "hasura",
  "hey-cli": "hey",
  "jfrog-cli": "jfrog",
  "newrelic-cli": "newrelic",
  "openfaas-cli": "openfaas",
  "opensearch-cli": "opensearch",
  "pre-commit": "precommit",
  "scala-cli": "scala",
  "scaleway-cli": "scaleway",
  "sentry-cli": "sentry",
  "spring-boot": "springboot",
  "stripe-cli": "stripe",
  "tekton-cli": "tekton",
  "victoria-metrics": "victoriametrics",
  "vultr-cli": "vultr",
  // AI agents
  "claude-code": "claudecode",
  "claude-desktop": "claude",
  "claude-app": "claude",
  "cursor-cli": "cursor",
  gemini: "googlegemini",
  "gemini-cli": "googlegemini",
  "github-copilot": "githubcopilot",
  copilot: "githubcopilot",
  "copilot-cli": "githubcopilot",
  zed: "zedindustries",
  // MCP servers
  "chrome-devtools": "googlechrome",
  "cloudflare-docs": "cloudflare",
  "hugging-face": "huggingface",
};

type Icon = { title: string; slug: string; hex: string; path: string; license?: { type: string } };
const bySlug = new Map(
  (Object.values(simpleIcons) as Icon[]).filter((icon) => icon?.slug).map((icon) => [icon.slug, icon]),
);
const slugs = new Map([...SAME.map((name) => [name, name] as const), ...Object.entries(OTHER)]);
const missing = [...slugs.values()].filter((slug) => !bySlug.has(slug));
if (missing.length) throw new Error(`Not in Simple Icons: ${missing.join(", ")}`);

const icons = [...new Set(slugs.values())].sort().map((slug) => bySlug.get(slug)!);

const licensed = icons.flatMap(({ title, license }) => (license ? [{ title, license: license.type }] : []));
const refused = licensed.filter(({ license }) => /-N[CD]\b|^custom$/.test(license));
if (refused.length) throw new Error(`License doesn't allow it: ${refused.map((icon) => icon.title).join(", ")}`);

const alias = [...slugs].filter(([id, slug]) => id !== slug).sort(([a], [b]) => a.localeCompare(b));

writeFileSync(
  join(import.meta.dir, "../apps/desktop/src/data/logos.ts"),
  `// Written by scripts/tool-logos.ts from Simple Icons. Don't edit by hand.

/** A logo's brand color and its path in a 24 × 24 box, by name. */
export const LOGOS: Record<string, readonly [hex: string, path: string]> = {
${icons.map((icon) => `  ${JSON.stringify(icon.slug)}: [${JSON.stringify(`#${icon.hex}`)}, ${JSON.stringify(icon.path)}],`).join("\n")}
};

/** Tools, agents, and servers known by another name than their logo. */
export const LOGO_ALIASES: Record<string, string> = {
${alias.map(([id, slug]) => `  ${JSON.stringify(id)}: ${JSON.stringify(slug)},`).join("\n")}
};
`,
);
console.log(`${icons.length} logos, ${alias.length} aliases`);
console.log("To credit in the README:");
for (const { title, license } of licensed.filter(({ license }) => license.startsWith("CC-BY"))) {
  console.log(`  ${title} (${license})`);
}
