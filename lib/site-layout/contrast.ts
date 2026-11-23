import { clampChroma, converter, formatHex, parse, wcagContrast, type Oklch, type Rgb } from "culori";

/**
 * Readability checks for owner colours (spec 049 FR-057/058, research R3). Pure and DB-free:
 * the editor uses it for live feedback, the API for enforcement.
 */

const toRgb = converter("rgb");
const toOklch = converter("oklch");

const BLACK: Rgb = { mode: "rgb", r: 0, g: 0, b: 0 };
const WHITE: Rgb = { mode: "rgb", r: 1, g: 1, b: 1 };

function rgb(hex: string): Rgb {
  const c = toRgb(parse(hex));
  if (!c) throw new Error(`invalid colour ${hex}`);
  return c;
}

/** Paint `top` (possibly translucent) over an opaque `under`. */
function over(top: Rgb, under: Rgb): Rgb {
  const a = top.alpha ?? 1;
  return { mode: "rgb", r: top.r * a + under.r * (1 - a), g: top.g * a + under.g * (1 - a), b: top.b * a + under.b * (1 - a) };
}

/**
 * Contrast of text over a background that may itself be translucent (an overlay on media).
 * The unknown underneath is bracketed by black and white; the worse result counts, so a pass
 * holds whatever the photo or video shows.
 */
export function contrastRatio(fg: string, bg: string): number {
  const f = rgb(fg);
  const b = rgb(bg);
  let worst = Infinity;
  for (const under of [BLACK, WHITE]) {
    const ground = over(b, under);
    worst = Math.min(worst, wcagContrast(over(f, ground), ground));
  }
  return worst;
}

export type TextRole = "body" | "large" | "outline";

/** 4.5:1 for normal text; 3:1 for headline/display text and button outlines (WCAG AA). */
export const requiredRatio = (role: TextRole) => (role === "body" ? 4.5 : 3);

/**
 * The closest colour to `fg` that passes against `bg`: same hue, only lightness moves (OKLCH),
 * clamped into sRGB. Returns null if even black and white cannot pass (impossible background).
 */
export function nearestPassing(fg: string, bg: string, min: number): string | null {
  if (contrastRatio(fg, bg) >= min) return formatHex(rgb(fg)) ?? fg;
  const base = toOklch(rgb(fg)) as Oklch;
  let best: { hex: string; dl: number } | null = null;
  for (const dir of [-1, 1]) {
    for (let step = 1; step <= 100; step++) {
      const l = (base.l ?? 0) + (dir * step) / 100;
      if (l < 0 || l > 1) break;
      const candidate = formatHex(clampChroma({ ...base, l, alpha: undefined }, "oklch"));
      if (candidate && contrastRatio(candidate, bg) >= min) {
        if (!best || step < best.dl) best = { hex: candidate, dl: step };
        break;
      }
    }
  }
  return best?.hex ?? null;
}

/** Format a ratio for Persian UI, e.g. «۳٫۲ به ۱». */
export const formatRatio = (ratio: number) => `${(Math.floor(ratio * 10) / 10).toLocaleString("fa-IR")} به ۱`;
