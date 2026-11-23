/**
 * Fonts available to the owner (spec 049 FR-060). Built-ins are self-hosted files in
 * public/fonts and live here as constants (never seeded); uploads are SiteFont rows.
 */

export type BuiltinFont = { ref: string; family: string; source: "site" | "library"; css: string | null };

export const BUILTIN_FONTS: BuiltinFont[] = [
  // Site fonts are already declared in app/globals.css — no extra @font-face needed.
  { ref: "site:vazirmatn", family: "Vazirmatn Variable", source: "site", css: null },
  { ref: "site:estedad", family: "Estedad Variable", source: "site", css: null },
  {
    ref: "lib:lalezar",
    family: "Lalezar",
    source: "library",
    css: `@font-face{font-family:"Lalezar";src:url("/fonts/lalezar-arabic-400-normal.woff2") format("woff2");font-weight:400;font-display:swap}`,
  },
  {
    ref: "lib:noto-naskh",
    family: "Noto Naskh Arabic",
    source: "library",
    css:
      `@font-face{font-family:"Noto Naskh Arabic";src:url("/fonts/noto-naskh-arabic-arabic-400-normal.woff2") format("woff2");font-weight:400;font-display:swap}` +
      `@font-face{font-family:"Noto Naskh Arabic";src:url("/fonts/noto-naskh-arabic-arabic-700-normal.woff2") format("woff2");font-weight:700;font-display:swap}`,
  },
];

/** Owner-visible family names: letters, digits, space, hyphen; 1–40 chars (FR-068). */
export const FAMILY_RE = /^[\p{L}\p{N} -]{1,40}$/u;

export type UploadedFont = { id: number; family: string; fileName: string; format: string };

const FORMATS: Record<string, string> = { woff2: "woff2", woff: "woff", truetype: "truetype", opentype: "opentype" };

/** Uploaded families are namespaced so an owner font can never shadow a site font name. */
export const uploadFamily = (id: number) => `hami-upload-${id}`;

/** CSS family name for a ref, or null when it is unknown (callers then fall back to the site font). */
export function familyFor(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const builtin = BUILTIN_FONTS.find((f) => f.ref === ref);
  if (builtin) return builtin.family;
  const m = /^upload:([1-9][0-9]*)$/.exec(ref);
  return m ? uploadFamily(Number(m[1])) : null;
}

/** Owner font first, site font after it: the browser falls back per character, so missing digits stay Persian (FR-063). */
export function fontStack(ref: string | null | undefined): string | undefined {
  const family = familyFor(ref);
  return family ? `"${family}", var(--font-ui)` : undefined;
}

/** @font-face rules for exactly the refs a page uses (FR-064 keeps this to ≤ 3 extra families). */
export function fontFaceCss(refs: Iterable<string>, uploads: UploadedFont[]): string {
  let css = "";
  const seen = new Set<string>();
  for (const ref of refs) {
    if (seen.has(ref)) continue;
    seen.add(ref);
    const builtin = BUILTIN_FONTS.find((f) => f.ref === ref);
    if (builtin) {
      css += builtin.css ?? "";
      continue;
    }
    const m = /^upload:([1-9][0-9]*)$/.exec(ref);
    const font = m ? uploads.find((u) => u.id === Number(m[1])) : undefined;
    if (!font || !/^[0-9a-f-]+\.(woff2|woff|ttf|otf)$/.test(font.fileName) || !FORMATS[font.format]) continue;
    css += `@font-face{font-family:"${uploadFamily(font.id)}";src:url("/api/site-media/${font.fileName}") format("${FORMATS[font.format]}");font-display:swap}`;
  }
  return css;
}

/** Distinct non-site fonts (lib: and upload:) — the ones that cost a download. */
export const isExtraFont = (ref: string) => ref.startsWith("lib:") || ref.startsWith("upload:");
