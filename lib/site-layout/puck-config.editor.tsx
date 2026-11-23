"use client";

import type { ReactNode } from "react";
import type { Config, Fields } from "@puckeditor/core";
import { Code2, EyeOff, LayoutTemplate } from "lucide-react";
import { BannersSection } from "@/components/sections/BannersSection";
import { ImageSection } from "@/components/sections/ImageSection";
import { SectionFrame } from "@/components/sections/SectionFrame";
import { SectionBadges } from "@/components/sections/SectionBadges";
import { badgesField, colorField, dateTimeField, fontField, mediaField } from "@/components/admin/sections/fields";
import { layoutSchema, NEVER_ADDABLE, SINGLETON_TYPES, type Section } from "./schema";
import { normalizeLayout } from "./normalize";
import { STATUS_LABEL, statusOf } from "./visibility";
import { TREATMENTS, CUSTOM_TREATMENT } from "./treatments";
import type { BadgeView, RenderContext } from "./render-context";

/**
 * Editor Puck config (spec 049 research R1). Same types as the storefront config; data
 * sections render as labelled placeholders here because the editor runs in the browser —
 * «پیش‌نمایش کامل» shows the real page.
 */

// Plain data only: Puck copies metadata into its canvas, which strips class instances such as Set.
export type EditorMetadata = { publishedIds: string[] | null; badges: Record<number, BadgeView> };

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`);

const SIZE_OPTIONS = [
  { label: "کوچک", value: "sm" },
  { label: "متن", value: "body" },
  { label: "بزرگ", value: "lg" },
  { label: "تیتر", value: "headline" },
  { label: "نمایشی", value: "display" },
];
const SPACE_OPTIONS = [
  { label: "بدون فاصله", value: "none" },
  { label: "کم", value: "sm" },
  { label: "متوسط", value: "md" },
  { label: "زیاد", value: "lg" },
  { label: "خیلی زیاد", value: "xl" },
];

const styleFields = {
  type: "object" as const,
  label: "رنگ و فونت",
  collapsible: true,
  objectFields: {
    bg: colorField("رنگ پس‌زمینه"),
    text: colorField("رنگ متن"),
    headingFont: fontField("فونت تیتر"),
    bodyFont: fontField("فونت متن"),
    ctaFont: fontField("فونت دکمه"),
    headingSize: { type: "select" as const, label: "اندازهٔ تیتر", options: [{ label: "پیش‌فرض", value: "" }, ...SIZE_OPTIONS] },
    bodySize: { type: "select" as const, label: "اندازهٔ متن", options: [{ label: "پیش‌فرض", value: "" }, ...SIZE_OPTIONS] },
    cta: {
      type: "object" as const,
      label: "رنگ دکمه",
      collapsible: true,
      objectFields: { fill: colorField("زمینهٔ دکمه"), text: colorField("متن دکمه"), border: colorField("حاشیهٔ دکمه") },
    },
  },
};

/** «عمومی»، «اندازه و نمایش»، «زمان‌بندی» — every section gets these (FR-002/025/035/039). */
const commonFields = {
  label: { type: "text" as const, label: "عنوان بخش (فقط در پنل)" },
  hidden: {
    type: "radio" as const,
    label: "نمایش",
    options: [
      { label: "نمایش", value: false },
      { label: "پنهان", value: true },
    ],
  },
  devices: {
    type: "radio" as const,
    label: "دستگاه",
    options: [
      { label: "همه", value: "all" },
      { label: "فقط دسکتاپ", value: "desktop" },
      { label: "فقط موبایل", value: "mobile" },
    ],
  },
  width: {
    type: "radio" as const,
    label: "عرض",
    options: [
      { label: "تمام‌عرض", value: "full" },
      { label: "محدود", value: "contained" },
    ],
  },
  height: {
    type: "select" as const,
    label: "ارتفاع",
    options: [
      { label: "طبیعی", value: "natural" },
      { label: "فشرده", value: "compact" },
      { label: "استاندارد", value: "standard" },
      { label: "بلند", value: "tall" },
    ],
  },
  spaceTop: { type: "select" as const, label: "فاصلهٔ بالا", options: SPACE_OPTIONS },
  spaceBottom: { type: "select" as const, label: "فاصلهٔ پایین", options: SPACE_OPTIONS },
  startsAt: dateTimeField("شروع نمایش"),
  endsAt: dateTimeField("پایان نمایش"),
  badgeIds: badgesField(),
  style: styleFields,
};

const builtinDefaults = {
  label: "",
  hidden: false,
  devices: "all",
  width: "full",
  height: "natural",
  spaceTop: "none",
  spaceBottom: "none",
  startsAt: null,
  endsAt: null,
  badgeIds: [],
  style: { cta: {} },
};
const newSectionDefaults = { ...builtinDefaults, width: "contained", spaceTop: "md", spaceBottom: "md" };

// Puck types render metadata as an open record; the editor always passes EditorMetadata.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyProps = Record<string, any> & { id: string; label?: string; hidden?: boolean; puck?: { metadata?: Partial<EditorMetadata> } };

function StatusChip({ props }: { props: AnyProps }) {
  const ids = props.puck?.metadata?.publishedIds;
  const status = statusOf(props as never, new Date(), Array.isArray(ids) ? new Set(ids) : undefined);
  return (
    <span className="inline-flex min-h-6 items-center gap-1 rounded-full bg-foreground/10 px-2 text-xs font-bold leading-6">
      {status === "hidden" ? <EyeOff aria-hidden="true" className="size-3" /> : null}
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Canvas wrapper: section label + status, dimmed when hidden. */
function EditorFrame({ props, title, children }: { props: AnyProps; title: string; children: ReactNode }) {
  return (
    <div style={{ opacity: props.hidden ? 0.45 : 1 }} className="relative">
      <div className="pointer-events-none absolute inset-x-2 top-2 z-30 flex items-center justify-between gap-2" dir="rtl">
        <span className="rounded-full bg-background/90 px-3 text-xs font-bold leading-7 text-foreground shadow">{props.label || title}</span>
        <StatusChip props={props} />
      </div>
      {children}
    </div>
  );
}

function Placeholder({ title, note, icon }: { title: string; note: string; icon?: ReactNode }) {
  return (
    <div className="mx-auto my-2 flex min-h-32 max-w-5xl flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-foreground/5 p-6 text-center" dir="rtl">
      {icon ?? <LayoutTemplate aria-hidden="true" className="size-6 text-muted-foreground" />}
      <p className="text-base font-bold leading-7">{title}</p>
      <p className="text-sm leading-6 text-muted-foreground">{note}</p>
    </div>
  );
}

const ctx = (props: AnyProps): RenderContext => ({ draft: true, badges: props.puck?.metadata?.badges ?? {} });

/** Validate one section the way the server will (so the canvas never renders an invalid shape). */
function parseSection(type: string, props: AnyProps): Section | null {
  const normalized = normalizeLayout({ content: [{ type, props }] }) as { content: unknown[] };
  const parsed = layoutSchema.safeParse(normalized);
  return parsed.success ? parsed.data.content[0] : null;
}

function framed(type: string, props: AnyProps, body: ReactNode) {
  const section = parseSection(type, props);
  if (!section) return body;
  const p = section.props;
  return (
    <SectionFrame {...p} startsAt={null} endsAt={null} badges={p.badgeIds.length ? <SectionBadges ids={p.badgeIds} ctx={ctx(props)} /> : undefined}>
      {body}
    </SectionFrame>
  );
}

const builtin = (title: string, note: string) => ({
  label: title,
  fields: commonFields as unknown as Fields,
  defaultProps: { ...builtinDefaults, label: title },
  permissions: { duplicate: false },
  render: (props: AnyProps) => (
    <EditorFrame props={props} title={title}>
      {framed("BrandFilm", props, <Placeholder title={title} note={note} />)}
    </EditorFrame>
  ),
});

const bannerItemFields = {
  media: mediaField("تصویر یا ویدیو (دسکتاپ)"),
  mobileMedia: mediaField("نسخهٔ موبایل (اختیاری)"),
  alt: { type: "textarea" as const, label: "متن جایگزین (برای نابینایان، الزامی)" },
  headline: { type: "text" as const, label: "تیتر (تا ۶۰ نویسه)" },
  body: { type: "textarea" as const, label: "متن (تا ۱۴۰ نویسه)" },
  ctaLabel: { type: "text" as const, label: "متن دکمه (تا ۲۴ نویسه)" },
  href: { type: "text" as const, label: "پیوند (مانند /shop یا https://…)" },
  textPosition: {
    type: "select" as const,
    label: "جای متن",
    options: [
      { label: "بدون متن", value: "none" },
      { label: "راست", value: "start" },
      { label: "وسط", value: "center" },
      { label: "چپ", value: "end" },
    ],
  },
  treatment: {
    type: "select" as const,
    label: "سبک نمایش",
    options: [...TREATMENTS.map((t) => ({ label: t.label, value: t.id })), { label: "رنگ‌های دلخواه", value: CUSTOM_TREATMENT }],
  },
  overlay: colorField("رنگ پوشش روی تصویر (سبک دلخواه)"),
  style: styleFields,
  countdown: {
    type: "object" as const,
    label: "شمارش معکوس",
    collapsible: true,
    objectFields: {
      target: dateTimeField("پایان شمارش"),
      onZero: {
        type: "select" as const,
        label: "در پایان شمارش",
        options: [
          { label: "پنهان شدن شمارنده", value: "hide-countdown" },
          { label: "پنهان شدن کل بنر", value: "hide-banner" },
          { label: "نمایش پیام", value: "message" },
        ],
      },
      message: { type: "text" as const, label: "پیام پایان (تا ۶۰ نویسه)" },
    },
  },
  startsAt: dateTimeField("شروع نمایش این بنر"),
  endsAt: dateTimeField("پایان نمایش این بنر"),
  badgeIds: badgesField(),
};

const newBanner = () => ({
  id: newId(),
  media: null,
  mobileMedia: null,
  alt: "",
  headline: "",
  body: "",
  ctaLabel: "",
  href: "",
  textPosition: "none",
  treatment: "brand-ink",
  overlay: null,
  style: { cta: {} },
  countdown: { target: null, onZero: "hide-countdown", message: "" },
  startsAt: null,
  endsAt: null,
  badgeIds: [],
});

const bannersFields = {
  display: {
    type: "select" as const,
    label: "چیدمان",
    options: [
      { label: "یک بنر", value: "single" },
      { label: "اسلایدر", value: "carousel" },
      { label: "کنار هم", value: "grid" },
      { label: "زیر هم", value: "stacked" },
    ],
  },
  autoplay: {
    type: "radio" as const,
    label: "حرکت خودکار اسلایدر",
    options: [
      { label: "روشن", value: true },
      { label: "خاموش", value: false },
    ],
  },
  intervalSec: { type: "number" as const, label: "فاصلهٔ اسلایدها (ثانیه، ۳ تا ۱۵)", min: 3, max: 15 },
  items: {
    type: "array" as const,
    label: "بنرها (تا ۱۰)",
    min: 1,
    max: 10,
    arrayFields: bannerItemFields,
    defaultItemProps: () => newBanner(),
    getItemSummary: (item: { headline?: string; alt?: string }, i?: number) => item.headline || item.alt || `بنر ${((i ?? 0) + 1).toLocaleString("fa-IR")}`,
  },
  ...commonFields,
};

function bannersRender(title: string) {
  return function Render(props: AnyProps) {
    const section = parseSection("Banners", props);
    return (
      <EditorFrame props={props} title={title}>
        {section && section.type === "Banners" ? (
          framed("Banners", props, <BannersSection section={section.props} ctx={ctx(props)} />)
        ) : (
          <Placeholder title={title} note="برای پیش‌نمایش، تصویر و متن جایگزین هر بنر را کامل کنید." />
        )}
      </EditorFrame>
    );
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const editorConfig: Config<any> = {
  categories: {
    banners: { title: "بنرها", components: ["Banners", "BannerSlider"] },
    content: { title: "محتوا", components: ["Image", "Code"] },
    shop: { title: "بخش‌های فروشگاه", components: ["FeaturedProducts", "DiscountedProducts", "BrandFilm", "CategoryHub", "BrandShowcase", "AssemblyBand"] },
    legacy: { title: "بخش‌های فعلی", components: ["Hero", "LegacyBlackFridayVideo", "LegacyBlackFriday"], visible: false },
  },
  root: { fields: {} },
  components: {
    Hero: {
      label: "بخش اصلی (هیرو)",
      fields: {
        announcements: {
          type: "array",
          label: "نوار اعلان (اولین اعلان فعال نمایش داده می‌شود)",
          max: 5,
          arrayFields: {
            text: { type: "text", label: "متن اعلان (تا ۸۰ نویسه)" },
            icon: {
              type: "select",
              label: "نماد",
              options: [
                { label: "تلگرام", value: "telegram" },
                { label: "اینستاگرام", value: "instagram" },
                { label: "تلفن", value: "phone" },
                { label: "بلندگو", value: "megaphone" },
                { label: "بدون نماد", value: "none" },
              ],
            },
            href: { type: "text", label: "پیوند (اختیاری)" },
            enabled: { type: "radio", label: "وضعیت", options: [{ label: "فعال", value: true }, { label: "غیرفعال", value: false }] },
            startsAt: dateTimeField("شروع"),
            endsAt: dateTimeField("پایان"),
            style: { type: "object", label: "رنگ و فونت اعلان", collapsible: true, objectFields: { bg: colorField("رنگ پس‌زمینه"), text: colorField("رنگ متن"), bodyFont: fontField("فونت") } },
          },
          defaultItemProps: () => ({ id: newId(), text: "", icon: "none", href: "", enabled: true, startsAt: null, endsAt: null, style: { cta: {} } }),
          getItemSummary: (item: { text?: string }) => item.text || "اعلان تازه",
        },
        ...commonFields,
      } as unknown as Fields,
      defaultProps: { ...builtinDefaults, label: "بخش اصلی (هیرو)", announcements: [] },
      permissions: { duplicate: false, delete: false },
      render: (props: AnyProps) => {
        const anns = (props.announcements as { text?: string; enabled?: boolean }[] | undefined) ?? [];
        const live = anns.filter((a) => a.enabled !== false && a.text);
        return (
          <EditorFrame props={props} title="بخش اصلی (هیرو)">
            <Placeholder title="بخش اصلی (هیرو)" note={live.length ? `اعلان: ${live[0].text}` : "بدون نوار اعلان"} />
          </EditorFrame>
        );
      },
    },
    LegacyBlackFridayVideo: { ...builtin("ویدیوی بلک‌فرایدی", "ویدیوی بلک‌فرایدی فعلی سایت"), permissions: { duplicate: false } },
    LegacyBlackFriday: { ...builtin("بنر بلک‌فرایدی", "بنر بلک‌فرایدی با شمارش معکوس"), permissions: { duplicate: false } },
    FeaturedProducts: builtin("محصولات ویژه", "ردیف محصولات از فهرست فروشگاه"),
    DiscountedProducts: builtin("محصولات تخفیف‌دار", "فقط وقتی محصول تخفیف‌دار باشد نمایش داده می‌شود"),
    BrandFilm: builtin("فیلم برند", "ویدیوی معرفی فروشگاه"),
    CategoryHub: builtin("دسته‌بندی‌ها", "قفسه‌های دسته‌بندی"),
    BrandShowcase: builtin("برندها", "فهرست برندها"),
    AssemblyBand: builtin("بخش پایانی", "معرفی خدمات و تماس"),
    Banners: {
      label: "بنر",
      fields: bannersFields as unknown as Fields,
      defaultProps: { ...newSectionDefaults, label: "بنر", display: "single", autoplay: true, intervalSec: 6, items: [newBanner()] },
      render: bannersRender("بنر"),
    },
    BannerSlider: {
      label: "چند بنر (اسلایدر)",
      fields: bannersFields as unknown as Fields,
      defaultProps: { ...newSectionDefaults, label: "اسلایدر بنر", display: "carousel", autoplay: true, intervalSec: 6, items: [newBanner(), newBanner(), newBanner()] },
      render: bannersRender("اسلایدر بنر"),
    },
    Image: {
      label: "تصویر",
      fields: {
        media: mediaField("تصویر", false),
        alt: { type: "textarea", label: "متن جایگزین (الزامی)" },
        href: { type: "text", label: "پیوند (اختیاری)" },
        ...commonFields,
      } as unknown as Fields,
      defaultProps: { ...newSectionDefaults, label: "تصویر", media: null, alt: "", href: "" },
      render: (props: AnyProps) => {
        const section = parseSection("Image", props);
        return (
          <EditorFrame props={props} title="تصویر">
            {section && section.type === "Image" ? framed("Image", props, <ImageSection section={section.props} />) : <Placeholder title="تصویر" note="یک تصویر بارگذاری و متن جایگزین را بنویسید." />}
          </EditorFrame>
        );
      },
    },
    Code: {
      label: "کد سفارشی",
      fields: {
        html: { type: "textarea", label: "کد HTML، CSS و اسکریپت (تا ۱۰۰ کیلوبایت)" },
        maxHeight: { type: "number", label: "حداکثر ارتفاع (پیکسل)", min: 80, max: 2000 },
        ...commonFields,
      } as unknown as Fields,
      defaultProps: { ...newSectionDefaults, label: "کد سفارشی", html: "", maxHeight: 480 },
      render: (props: AnyProps) => (
        <EditorFrame props={props} title="کد سفارشی">
          <Placeholder
            title="کد سفارشی"
            icon={<Code2 aria-hidden="true" className="size-6 text-muted-foreground" />}
            note="اسکریپت‌های این بخش در یک قاب جداگانه اجرا می‌شوند و به صفحهٔ فروشگاه، ورود کاربران یا سبد خرید دسترسی ندارند؛ ابزارهایی مانند چت یا آمار سراسری سایت از این بخش کار نمی‌کنند. برای دیدن نتیجه، ذخیره کنید و «پیش‌نمایش کامل» را بزنید."
          />
        </EditorFrame>
      ),
    },
  },
};

/** Types the "add section" drawer may offer right now (FR-006): singletons only while absent. */
export function canInsert(type: string, presentTypes: ReadonlySet<string>) {
  if (NEVER_ADDABLE.has(type)) return false;
  return !(SINGLETON_TYPES.has(type) && presentTypes.has(type));
}
