import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { layoutSchema } from "@/lib/site-layout/schema";
import { validateLayout, type Lookup } from "@/lib/site-layout/validate";

const now = new Date("2026-11-24T12:00:00.000Z");
const image = { kind: "image", url: "/api/site-media/a.webp", width: 10, height: 10 };
const lookup: Lookup = { badgeIds: new Set([1]), uploadFontIds: new Set([7, 8]), badgeFonts: new Map([[1, null]]) };
const layout = (content: unknown[]) => layoutSchema.parse({ content });
const run = (content: unknown[], mode: "save" | "publish" = "save") => validateLayout(layout(content), mode, lookup, now);
const banner = (over: Record<string, unknown> = {}) => ({ type: "Banners", props: { id: "s", items: [{ id: "b", media: image, alt: "x", ...over }] } });

describe("validateLayout", () => {
  it("passes the default homepage for save and publish", () => {
    expect(validateLayout(DEFAULT_HOME_LAYOUT, "publish", lookup, now)).toEqual({ issues: [], warnings: [] });
  });

  it("rejects duplicate ids and a second singleton", () => {
    const r = run([
      { type: "BrandFilm", props: { id: "a" } },
      { type: "BrandFilm", props: { id: "a" } },
    ]);
    expect(r.issues.map((i) => i.message)).toEqual(expect.arrayContaining(["شناسهٔ تکراری در صفحه وجود دارد.", "این بخش فقط یک بار در صفحه مجاز است."]));
  });

  it("rejects startsAt ≥ endsAt and warns on a countdown already past", () => {
    const r = run([
      { type: "BrandFilm", props: { id: "a", startsAt: "2026-12-02T00:00:00Z", endsAt: "2026-12-01T00:00:00Z" } },
      banner({ textPosition: "center", headline: "x", countdown: { target: "2026-11-01T00:00:00Z", onZero: "hide-countdown" } }),
    ]);
    expect(r.issues.some((i) => i.message === "زمان شروع باید پیش از زمان پایان باشد.")).toBe(true);
    expect(r.warnings.some((w) => w.path.endsWith("countdown.target"))).toBe(true);
  });

  it("blocks a low-contrast pair with ratio, required and a passing suggestion", () => {
    const r = run([{ type: "BrandFilm", props: { id: "a", style: { bg: "#888888", text: "#777777" } } }]);
    const issue = r.issues.find((i) => i.path.endsWith("style.text"));
    expect(issue).toMatchObject({ required: 4.5 });
    expect(issue?.ratio).toBeLessThan(4.5);
    expect(issue?.suggestion).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("requires a background when a text colour is set", () => {
    const r = run([{ type: "BrandFilm", props: { id: "a", style: { text: "#000000" } } }]);
    expect(r.issues[0]?.path).toBe("content.0.props.style.bg");
  });

  it("checks CTA text against its fill", () => {
    const r = run([{ type: "BrandFilm", props: { id: "a", style: { cta: { fill: "#E5D3B3", text: "#FFFFFF" } } } }]);
    expect(r.issues.some((i) => i.path.endsWith("cta.text"))).toBe(true);
  });

  it("requires an overlay for text over media with a custom treatment (FR-058)", () => {
    const r = run([banner({ textPosition: "start", headline: "سلام", treatment: "custom" })]);
    expect(r.issues.some((i) => i.path.endsWith("overlay"))).toBe(true);
  });

  it("refuses text on the transparent 'none' treatment", () => {
    const r = run([banner({ textPosition: "start", headline: "سلام", body: "متن", treatment: "none" })]);
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it("accepts the brand treatments as shipped", () => {
    for (const treatment of ["brand-ink", "brand-oxblood", "brand-champagne"]) {
      const r = run([banner({ textPosition: "start", headline: "سلام", body: "متن", treatment })]);
      expect(r.issues, treatment).toEqual([]);
    }
  });

  it("limits visible extra fonts to 3 on publish only", () => {
    const font = (id: string, headingFont: string) => ({ type: "Image", props: { id, media: image, alt: "x", style: { headingFont } } });
    const four = [font("a", "lib:lalezar"), font("b", "lib:noto-naskh"), font("c", "upload:7"), font("d", "upload:8")];
    expect(run(four, "save").issues).toEqual([]);
    const pub = run(four, "publish");
    expect(pub.issues[0]?.message).toContain("a، b، c، d");
    // Site fonts and hidden sections don't count.
    const ok = [font("a", "lib:lalezar"), font("b", "lib:noto-naskh"), font("c", "upload:7"), font("d", "site:estedad")];
    expect(run(ok, "publish").issues).toEqual([]);
  });

  it("reports badges and uploaded fonts that no longer exist", () => {
    const r = run([{ type: "BrandFilm", props: { id: "a", badgeIds: [99], style: { bodyFont: "upload:99" } } }]);
    expect(r.issues.map((i) => i.message)).toEqual(expect.arrayContaining(["این برچسب دیگر وجود ندارد.", "یکی از فونت‌های انتخاب‌شده حذف شده است."]));
  });

  it("asks for confirmation before publishing a page with nothing visible", () => {
    expect(run([{ type: "BrandFilm", props: { id: "a", hidden: true } }], "publish").needsConfirm).toBe("empty");
    expect(run([{ type: "BrandFilm", props: { id: "a", hidden: true } }], "save").needsConfirm).toBeUndefined();
  });
});
