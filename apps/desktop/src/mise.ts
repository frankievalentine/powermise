import type { OutdatedReport, OutdatedTool, PackageReport, PackageUpdate, Platform, ToolVersion } from "./api";
import registryOs from "./data/registry-os.json";

/** mise's OS names → powermise platforms (WSL runs Linux tools). */
const MISE_OS: Record<string, Platform[]> = { linux: ["linux", "wsl"], macos: ["darwin"], windows: ["win32"] };
const LIMITED = (registryOs as { os: Record<string, string[]> }).os;

/** The platforms a registry tool installs on, or `null` when it has no limit.
 *  From mise's registry `os` lists (scripts/registry-os.py); mise skips the
 *  tool anywhere else. */
export function toolPlatforms(short: string): Platform[] | null {
  const systems = LIMITED[short];
  return systems ? systems.flatMap((system) => MISE_OS[system] ?? []) : null;
}

/** Whether mise installs this registry tool on `platform`. */
export function runsOn(short: string, platform: Platform): boolean {
  return toolPlatforms(short)?.includes(platform) ?? true;
}

/** Where a tool version comes from, in words. */
export function sourceLabel(version: ToolVersion, miseConfigDir: string, home: string): string {
  const path = version.source?.path;
  if (!path) return "Installed, not in use";
  if (isGlobalPath(path, miseConfigDir)) return "Global";
  return path.startsWith(home) ? `~${path.slice(home.length)}` : path;
}

/** Whether a config path is the global mise config. */
export function isGlobalPath(path: string, miseConfigDir: string): boolean {
  return path.startsWith(`${miseConfigDir}/`) || path.startsWith(`${miseConfigDir}\\`);
}

/** The version an upgrade moves to: past a pin when there is one. */
export function upgradeTarget(entry: OutdatedTool): string {
  return entry.bump ?? entry.latest;
}

/** Languages whose *minor* versions change behavior: Python 3.13 → 3.14 is a
 *  move to plan, like Node 22 → 24. */
const MINOR_IS_MAJOR = new Set(["python", "ruby", "php", "lua"]);

const versionNumbers = (version: string): number[] =>
  (version.match(/\d+(?:\.\d+)*/)?.[0] ?? "").split(".").filter(Boolean).map(Number);

/** "just now", "5 minutes ago", "yesterday". */
export function timeAgo(date: Date, now = Date.now()): string {
  const seconds = Math.round((date.getTime() - now) / 1000);
  if (seconds > -60) return "just now";
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  const [unit, size] = units.find(([, size]) => -seconds >= size)!;
  return format.format(Math.trunc(seconds / size), unit);
}

/** How long something takes: "under a second", "12s", "3m 20s", "1h 5m". */
export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 1) return "under a second";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes}m ${seconds % 60}s` : `${minutes}m`;
  return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${Math.floor(minutes / 60)}h`;
}

/** Whether version `a` is newer than `b`, number by number. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [versionNumbers(a), versionNumbers(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

/** Whether an upgrade can break things: a new major version (or a new 0.x,
 *  or a new minor of a language above). When the versions can't be compared,
 *  it counts as one, so it's never upgraded along with the routine ones. */
export function isMajorUpgrade(entry: OutdatedTool): boolean {
  const from = versionNumbers(entry.current ?? entry.requested ?? "");
  const to = versionNumbers(upgradeTarget(entry));
  if (!from.length || !to.length) return true;
  // Date-numbered releases (2025.12 → 2026.1) have no major versions.
  if (from[0] >= 1900 && to[0] >= 1900) return false;
  if (from[0] !== to[0]) return true;
  const minorCounts = from[0] === 0 || MINOR_IS_MAJOR.has(entry.name.split(":").pop() ?? entry.name);
  return minorCounts && from[1] !== undefined && to[1] !== undefined && from[1] !== to[1];
}

/** Whether a package is a font: Homebrew names every one `font-…`. */
export const isFont = (entry: PackageUpdate): boolean => entry.kind === "cask" && /(^|\/)font-/.test(entry.name);

/** Homebrew updates for every day. Pinned ones are held back on purpose, and
 *  fonts are upgraded on their own: one Nerd Fonts release can mean dozens of
 *  large downloads. */
export function packagesToUpgrade(report: PackageReport | null): PackageUpdate[] {
  return (report?.updates ?? []).filter((entry) => !entry.pinned && !isFont(entry));
}

/** Everything the Updates tab counts: global tools, Homebrew packages, and
 *  apps (not fonts). */
export function updateCount(mise: { outdated: OutdatedReport | null; packages: PackageReport | null }): number {
  return Object.keys(mise.outdated ?? {}).length + packagesToUpgrade(mise.packages).length;
}

/** The home directory: as reported, or else from the mise config dir (`~/.config/mise`). */
export function homeFrom(env: { home: string | null; miseConfigDir: string }): string {
  return env.home ?? env.miseConfigDir.replace(/[\\/]\.config[\\/]mise$/, "");
}

/** A path with the home directory shown as `~`: `/Users/me`, `/home/me`, or
 *  `C:\Users\me` (or the given home, when it's somewhere else). */
export function prettyPath(path: string, home?: string | null): string {
  if (home && path.startsWith(home)) return `~${path.slice(home.length)}`;
  return path.replace(/^(\/(Users|home)\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)/, "~");
}

/** mise's core tools: languages whose installers are built in
 *  (https://mise.jdx.dev/core-tools.html). */
export const CORE_TOOLS = ["bun", "deno", "dotnet", "elixir", "erlang", "go", "java", "node", "python", "ruby", "rust", "swift", "zig"];

/** Short backend label from a registry backend like `aqua:jqlang/jq`. */
export function backendLabel(backend: string): string {
  const name = backend.split(":")[0];
  // Core tools' installers are part of mise itself.
  return name === "core" ? "built in" : name;
}
