import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { isSafeHref, layoutSchema, sectionSchema } from "@/lib/site-layout/schema";

const image = { kind: "image", url: "/api/site-media/a1.webp", width: 1600, height: 900 };
const banner = (over: Record<string, unknown> = {}) => ({ id: "b1", media: image, alt: "بنر", ...over });
const banners = (props: Record<string, unknown> = {}) => ({ type: "Banners", props: { id: "s1", items: [banner()], ...props } });

const parses = (section: unknown) => sectionSchema.safeParse(section).success;

describe("layout schema", () => {
  it("accepts the default homepage, in today's order", () => {
    const parsed = layoutSchema.parse(DEFAULT_HOME_LAYOUT);
    expect(parsed.content.map((s) => s.type)).toEqual([
      "Hero",
      "LegacyBlackFridayVideo",
      "LegacyBlackFriday",
      "FeaturedProducts",
      "BrandFilm",
      "DiscountedProducts",
      "CategoryHub",
      "BrandShowcase",
      "AssemblyBand",
    ]);
    // Built-ins carry no frame props, which is what keeps the homepage pixel-identical.
    for (const s of parsed.content) {
      expect(s.props).toMatchObject({ width: "full", height: "natural", spaceTop: "none", spaceBottom: "none", devices: "all", style: null });
    }
  });

  it("strips unknown props instead of storing them", () => {
    const parsed = sectionSchema.parse({ type: "BrandFilm", props: { id: "x", onClick: "alert(1)" } });
    expect(parsed.props).not.toHaveProperty("onClick");
  });

  it.each([
    ["label", { label: "x".repeat(61) }],
    ["badgeIds", { badgeIds: [1, 2, 3, 4] }],
    ["devices", { devices: "tablet" }],
    ["spaceTop", { spaceTop: "huge" }],
  ])("rejects common prop %s one past its bound", (_name, props) => {
    expect(parses({ type: "BrandFilm", props: { id: "x", ...props } })).toBe(false);
  });

  it.each([
    ["alt empty", banner({ alt: "" })],
    ["alt > 150", banner({ alt: "x".repeat(151) })],
    ["headline > 60", banner({ headline: "x".repeat(61) })],
    ["body > 140", banner({ body: "x".repeat(141) })],
    ["ctaLabel > 24", banner({ ctaLabel: "x".repeat(25), href: "/shop" })],
    ["ctaLabel without href", banner({ ctaLabel: "بخرید" })],
    ["video without poster", banner({ media: { ...image, kind: "video", url: "/api/site-media/a.mp4" } })],
    ["media outside allowed roots", banner({ media: { ...image, url: "https://evil.example/x.png" } })],
    ["media path traversal", banner({ media: { ...image, url: "/api/site-media/../../etc/passwd" } })],
    ["width 0", banner({ media: { ...image, width: 0 } })],
    ["width 10001", banner({ media: { ...image, width: 10001 } })],
    ["countdown message missing", banner({ countdown: { target: "2026-12-01T00:00:00Z", onZero: "message" } })],
  ])("rejects a banner with %s", (_name, item) => {
    expect(parses(banners({ items: [item] }))).toBe(false);
  });

  it("limits banner groups to 1–10 items and interval to 3–15 s", () => {
    expect(parses(banners({ items: [] }))).toBe(false);
    expect(parses(banners({ items: Array.from({ length: 11 }, (_, i) => banner({ id: `b${i}` })) }))).toBe(false);
    expect(parses(banners({ intervalSec: 2 }))).toBe(false);
    expect(parses(banners({ intervalSec: 16 }))).toBe(false);
    expect(parses(banners({ intervalSec: 3 }))).toBe(true);
  });

  it("validates colours, font refs and size steps strictly", () => {
    const styled = (style: unknown) => parses({ type: "BrandFilm", props: { id: "x", style } });
    expect(styled({ bg: "#112233", text: "#FFFFFFCC" })).toBe(true);
    expect(styled({ bg: "red" })).toBe(false);
    expect(styled({ bg: "#112233; background:url(x)" })).toBe(false);
    expect(styled({ headingFont: "upload:3" })).toBe(true);
    expect(styled({ headingFont: "Arial" })).toBe(false);
    expect(styled({ headingFont: "upload:0" })).toBe(false);
    expect(styled({ headingSize: "huge" })).toBe(false);
  });

  it("caps code at 100 KB and announcements at 5", () => {
    expect(parses({ type: "Code", props: { id: "c", html: "x".repeat(100 * 1024) } })).toBe(true);
    expect(parses({ type: "Code", props: { id: "c", html: "x".repeat(100 * 1024 + 1) } })).toBe(false);
    const ann = (i: number) => ({ id: `a${i}`, text: "اعلان" });
    expect(parses({ type: "Hero", props: { id: "h", announcements: [1, 2, 3, 4, 5].map(ann) } })).toBe(true);
    expect(parses({ type: "Hero", props: { id: "h", announcements: [1, 2, 3, 4, 5, 6].map(ann) } })).toBe(false);
    expect(parses({ type: "Hero", props: { id: "h", announcements: [{ id: "a", text: "x".repeat(81) }] } })).toBe(false);
  });
});

describe("isSafeHref", () => {
  it.each(["javascript:alert(1)", "data:text/html,x", "//evil.com", "http://x.com", "https://", "/\\evil.com", "JaVaScRiPt:alert(1)", " /shop x"])(
    "rejects %s",
    (href) => expect(isSafeHref(href)).toBe(false),
  );
  it.each(["/shop", "/shop/iphone-16?color=black#top", "https://t.me/HAMI_HAMRAH_ABBASI"])("accepts %s", (href) => {
    expect(isSafeHref(href)).toBe(true);
  });
});
