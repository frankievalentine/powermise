import type { AppContext } from "../App";
import { updateCount } from "../mise";
import { PageTabs } from "./ui";

/** My Tools: what's installed, and what has an update. */
export function MyToolsTabs({ context, current }: { context: AppContext; current: "installed" | "updates" }) {
  const updates = updateCount(context.mise);
  return (
    <PageTabs
      label="My Tools"
      current={current}
      onSelect={(kind) => context.navigate({ kind })}
      tabs={[
        { value: "installed", label: "Installed" },
        { value: "updates", label: "Updates", badge: updates },
      ]}
    />
  );
}

/** AI Setups › Browse: the harnesses, and what they can bring along. */
export function HarnessesTabs({
  context,
  current,
}: {
  context: AppContext;
  current: "harnesses" | "mcp" | "integrations" | "skills";
}) {
  return (
    <PageTabs
      label="Browse"
      current={current}
      onSelect={(kind) => context.navigate({ kind })}
      tabs={[
        { value: "harnesses", label: "AI Agents" },
        { value: "mcp", label: "MCP Servers" },
        { value: "integrations", label: "Plugins" },
        { value: "skills", label: "Skills" },
      ]}
    />
  );
}
