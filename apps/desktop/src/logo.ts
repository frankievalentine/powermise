import { LOGO_ALIASES, LOGOS } from "./data/logos";

export interface Logo {
  path: string;
  /** Its color on light and dark tiles: the brand's, or the text color when
   *  the brand's would be too faint there. */
  light: string;
  dark: string;
}

/** Relative luminance (WCAG) of `#rrggbb`. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** Below this a logo gets lost on its tile. */
const READABLE = 2.2;
const LIGHT_TILE = 0.95;
const DARK_TILE = 0.012;

/** The logo for a tool, AI agent, or MCP server, by its id. A tool named with
 *  its source (`npm:prettier`) uses the plain name's. */
export function logoFor(id: string): Logo | null {
  const source = /^[a-z]+:([^/@]+)$/.exec(id);
  const name = source ? source[1] : id;
  const key = Object.hasOwn(LOGO_ALIASES, name) ? LOGO_ALIASES[name] : name;
  if (!Object.hasOwn(LOGOS, key)) return null;
  const [hex, path] = LOGOS[key];
  const brand = luminance(hex);
  return {
    path,
    light: contrast(brand, LIGHT_TILE) >= READABLE ? hex : "var(--text)",
    dark: contrast(brand, DARK_TILE) >= READABLE ? hex : "var(--text)",
  };
}
