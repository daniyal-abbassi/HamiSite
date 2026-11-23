import type { CSSProperties } from "react";
import type { StyleSettings } from "./schema";
import { fontStack } from "./fonts";

/**
 * Owner styling becomes CSS custom properties on the item's own root only (FR-056): nothing
 * reaches :root, the header or other sections, and dark mode never remaps them (FR-067).
 * Values are already regex-validated colours / font refs / size steps, so no raw CSS can enter.
 */
export function styleVars(style: StyleSettings | null | undefined): CSSProperties | undefined {
  if (!style) return undefined;
  const vars: Record<string, string> = {};
  const set = (key: string, value: string | null | undefined) => {
    if (value) vars[key] = value;
  };
  set("--s-bg", style.bg);
  set("--s-text", style.text);
  set("--s-head-font", fontStack(style.headingFont));
  set("--s-body-font", fontStack(style.bodyFont));
  set("--s-cta-font", fontStack(style.ctaFont));
  set("--s-head-size", style.headingSize ? `var(--s-step-${style.headingSize})` : null);
  set("--s-body-size", style.bodySize ? `var(--s-step-${style.bodySize})` : null);
  set("--s-cta-fill", style.cta?.fill);
  set("--s-cta-text", style.cta?.text);
  set("--s-cta-border", style.cta?.border);
  return Object.keys(vars).length ? (vars as CSSProperties) : undefined;
}
