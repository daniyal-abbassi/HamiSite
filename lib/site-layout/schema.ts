import { z } from "zod";

/**
 * The layout document (spec 049, data-model §2): Puck `Data` whose sections are validated here.
 * This is the single validator — the editor, the admin API and the storefront renderer all
 * parse through it. Unknown keys are stripped, so a client can never smuggle extra props.
 */

export const COLOR_RE = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
export const FONT_REF_RE = /^(site:(vazirmatn|estedad)|lib:(lalezar|noto-naskh)|upload:[1-9][0-9]*)$/;

const fa = {
  tooLong: (max: number) => `حداکثر ${max.toLocaleString("fa-IR")} نویسه مجاز است.`,
  color: "کد رنگ باید به شکل #RRGGBB یا #RRGGBBAA باشد.",
  font: "فونت انتخاب‌شده معتبر نیست.",
  href: "پیوند باید مسیری داخلی (مانند /shop) یا نشانی https باشد.",
  date: "تاریخ معتبر نیست.",
  media: "نشانی رسانه معتبر نیست.",
};

const text = (max: number) => z.string().trim().max(max, fa.tooLong(max));
export const colorSchema = z.string().regex(COLOR_RE, fa.color);
export const fontRefSchema = z.string().regex(FONT_REF_RE, fa.font);

/** Internal path (`/x`, never `//host`) or an `https://` URL. Everything else — javascript:, data:, http: — is refused. */
export function isSafeHref(value: string): boolean {
  if (/^\/(?!\/)/.test(value)) return !/[\s\\]/.test(value);
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}
export const hrefSchema = z.string().trim().max(2000).refine(isSafeHref, fa.href);

const isoDate = z.string().refine((v) => !Number.isNaN(Date.parse(v)), fa.date);
const nullableDate = isoDate.nullable().optional().default(null);

export const SIZE_STEPS = ["sm", "body", "lg", "headline", "display"] as const;
export const SPACE_STEPS = ["none", "sm", "md", "lg", "xl"] as const;

export const styleSchema = z.object({
  bg: colorSchema.nullable().optional(),
  text: colorSchema.nullable().optional(),
  headingFont: fontRefSchema.nullable().optional(),
  bodyFont: fontRefSchema.nullable().optional(),
  ctaFont: fontRefSchema.nullable().optional(),
  headingSize: z.enum(SIZE_STEPS).nullable().optional(),
  bodySize: z.enum(SIZE_STEPS).nullable().optional(),
  cta: z
    .object({ fill: colorSchema, text: colorSchema, border: colorSchema.nullable().optional() })
    .nullable()
    .optional(),
});
export type StyleSettings = z.infer<typeof styleSchema>;

const MEDIA_PREFIXES = ["/api/site-media/", "/videos/", "/images/"];
const mediaUrl = z
  .string()
  .refine((v) => MEDIA_PREFIXES.some((p) => v.startsWith(p)) && !v.includes("..") && !/[\s"'<>\\]/.test(v), fa.media);

export const mediaSchema = z
  .object({
    kind: z.enum(["image", "video"]),
    url: mediaUrl,
    width: z.number().int().min(1).max(10000),
    height: z.number().int().min(1).max(10000),
    poster: mediaUrl.nullable().optional(),
  })
  .refine((m) => m.kind !== "video" || !!m.poster, { message: "بنر ویدیویی به تصویر پوستر نیاز دارد.", path: ["poster"] });
export type Media = z.infer<typeof mediaSchema>;

/** Common props on every section (data-model §2 "Common props"). */
const common = {
  id: z.string().min(1).max(100),
  label: text(60).optional().default(""),
  hidden: z.boolean().optional().default(false),
  devices: z.enum(["all", "desktop", "mobile"]).optional().default("all"),
  width: z.enum(["full", "contained"]).optional().default("full"),
  height: z.enum(["compact", "standard", "tall", "natural"]).optional().default("natural"),
  spaceTop: z.enum(SPACE_STEPS).optional().default("none"),
  spaceBottom: z.enum(SPACE_STEPS).optional().default("none"),
  startsAt: nullableDate,
  endsAt: nullableDate,
  badgeIds: z.array(z.number().int().positive()).max(3).optional().default([]),
  style: styleSchema.nullable().optional().default(null),
};

export const announcementSchema = z.object({
  id: z.string().min(1).max(100),
  text: text(80).min(1, "متن اعلان خالی است."),
  icon: z.enum(["telegram", "instagram", "phone", "megaphone", "none"]).default("none"),
  href: hrefSchema.nullable().optional().default(null),
  startsAt: nullableDate,
  endsAt: nullableDate,
  enabled: z.boolean().default(true),
  style: styleSchema.nullable().optional().default(null),
});
export type Announcement = z.infer<typeof announcementSchema>;

export const countdownSchema = z
  .object({
    target: isoDate,
    onZero: z.enum(["hide-banner", "hide-countdown", "message"]),
    message: text(60).nullable().optional(),
  })
  .refine((c) => c.onZero !== "message" || !!c.message?.trim(), { message: "متن پایان شمارش را بنویسید.", path: ["message"] });

export const bannerSchema = z
  .object({
    id: z.string().min(1).max(100),
    media: mediaSchema,
    mobileMedia: mediaSchema.nullable().optional().default(null),
    alt: text(150).min(1, "متن جایگزین تصویر را بنویسید."),
    headline: text(60).optional().default(""),
    body: text(140).optional().default(""),
    ctaLabel: text(24).optional().default(""),
    href: hrefSchema.nullable().optional().default(null),
    textPosition: z.enum(["start", "center", "end", "none"]).default("none"),
    treatment: z.string().max(40).default("brand-ink"),
    overlay: colorSchema.nullable().optional().default(null),
    style: styleSchema.nullable().optional().default(null),
    countdown: countdownSchema.nullable().optional().default(null),
    startsAt: nullableDate,
    endsAt: nullableDate,
    badgeIds: z.array(z.number().int().positive()).max(3).optional().default([]),
  })
  .refine((b) => !b.ctaLabel || !!b.href, { message: "برای دکمه، پیوند لازم است.", path: ["href"] });
export type Banner = z.infer<typeof bannerSchema>;

const section = <T extends string, P extends z.ZodRawShape>(type: T, props: P) =>
  z.object({ type: z.literal(type), props: z.object({ ...common, ...props }) });

export const BUILTIN_TYPES = [
  "Hero",
  "FeaturedProducts",
  "DiscountedProducts",
  "BrandFilm",
  "CategoryHub",
  "BrandShowcase",
  "AssemblyBand",
  "LegacyBlackFridayVideo",
  "LegacyBlackFriday",
] as const;
/** Types that may appear at most once on a page (data-model §2.2). */
export const SINGLETON_TYPES: ReadonlySet<string> = new Set(BUILTIN_TYPES);
/** Built-ins the owner can never add from the catalogue (only keep, move, hide or delete). */
export const NEVER_ADDABLE: ReadonlySet<string> = new Set(["Hero", "LegacyBlackFridayVideo", "LegacyBlackFriday"]);

export const sectionSchema = z.discriminatedUnion("type", [
  section("Hero", { announcements: z.array(announcementSchema).max(5).default([]) }),
  section("FeaturedProducts", {}),
  section("DiscountedProducts", {}),
  section("BrandFilm", {}),
  section("CategoryHub", {}),
  section("BrandShowcase", {}),
  section("AssemblyBand", {}),
  section("LegacyBlackFridayVideo", {}),
  section("LegacyBlackFriday", {}),
  section("Banners", {
    display: z.enum(["single", "carousel", "grid", "stacked"]).default("single"),
    autoplay: z.boolean().default(true),
    intervalSec: z.number().int().min(3).max(15).default(6),
    items: z.array(bannerSchema).min(1, "دست‌کم یک بنر لازم است.").max(10),
  }),
  section("Image", {
    media: mediaSchema,
    alt: text(150).min(1, "متن جایگزین تصویر را بنویسید."),
    href: hrefSchema.nullable().optional().default(null),
  }),
  section("Code", {
    html: z.string().max(100 * 1024, "حداکثر حجم کد ۱۰۰ کیلوبایت است."),
    maxHeight: z.number().int().min(80).max(2000).default(480),
  }),
]);
export type Section = z.infer<typeof sectionSchema>;
export type SectionType = Section["type"];
export type SectionOf<T extends SectionType> = Extract<Section, { type: T }>;

export const layoutSchema = z.object({
  root: z.object({ props: z.object({ title: text(60).optional().default("") }).optional().default({}) }).default({}),
  content: z.array(sectionSchema).max(60),
});
export type Layout = z.infer<typeof layoutSchema>;
