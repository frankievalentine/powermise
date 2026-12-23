import { useState, type CSSProperties, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { type ToolProvider } from "../api";
import { PROVIDER_HINT, PROVIDER_LABEL, monogramLetters } from "../catalog";
import { logoFor } from "../logo";

/** The tile beside a name: the project's logo when there is one, or else its
 *  letters. `plain` is for names people choose (folders, skills), which can
 *  match a brand they have nothing to do with. */
export function Monogram({
  id,
  title,
  size = 36,
  plain = false,
}: {
  id: string;
  title: string;
  size?: number;
  plain?: boolean;
}) {
  const logo = plain ? null : logoFor(id);
  return (
    <div
      className={`monogram${logo ? " logo" : ""}`}
      aria-hidden
      style={
        {
          width: size,
          height: size,
          fontSize: size * 0.38,
          "--logo-light": logo?.light,
          "--logo-dark": logo?.dark,
        } as CSSProperties
      }
    >
      {logo ? (
        <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill="currentColor">
          <path d={logo.path} />
        </svg>
      ) : (
        monogramLetters(title)
      )}
    </div>
  );
}

export function ProviderBadge({
  provider,
}: {
  provider: (Pick<ToolProvider, "kind" | "version"> & { package?: string; key?: string }) | undefined;
}) {
  if (!provider) return <span className="badge red">Not available</span>;
  return (
    <span
      className="badge"
      title={`${PROVIDER_HINT[provider.kind]}\n${provider.key ?? provider.package ?? ""} ${provider.version}`.trim()}
    >
      {PROVIDER_LABEL[provider.kind]}
    </span>
  );
}

/** A shell command shown verbatim with a copy button — the app's way of never
 *  hiding what it runs. */
export function CommandBlock({ command, prompt = "$" }: { command: string; prompt?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard can be unavailable (permissions); the text stays selectable.
    }
  };
  return (
    <div className="command">
      <span className="prompt">{prompt}</span>
      <code>{command}</code>
      <button className="icon-button" onClick={copy} aria-label="Copy command" title="Copy">
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  );
}

export function Checkbox({ checked }: { checked: boolean }) {
  return (
    <span className={`checkbox${checked ? " checked" : ""}`} aria-hidden>
      {checked && <Check size={12} strokeWidth={3} />}
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <h2 className="section-title">{title}</h2>
      {note && <p className="section-note">{note}</p>}
      {children}
    </section>
  );
}

/** Renders a unified diff with added/removed lines colored. */
export function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="code-view">
      {diff.split("\n").map((line, index) => {
        const kind = line.startsWith("+++") || line.startsWith("---")
          ? "meta"
          : line.startsWith("+")
            ? "add"
            : line.startsWith("-")
              ? "del"
              : "";
        return (
          <div key={index} className={kind}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

/** Tabs that switch between sibling pages (My Tools: Installed · Updates). */
export function PageTabs<T extends string>({
  tabs,
  current,
  onSelect,
  label,
}: {
  tabs: { value: T; label: string; badge?: number }[];
  current: T;
  onSelect: (value: T) => void;
  label: string;
}) {
  return (
    <div className="page-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={tab.value === current}
          className={`page-tab${tab.value === current ? " selected" : ""}`}
          onClick={() => onSelect(tab.value)}
        >
          {tab.label}
          {!!tab.badge && <span className="page-tab-badge">{tab.badge}</span>}
        </button>
      ))}
    </div>
  );
}
