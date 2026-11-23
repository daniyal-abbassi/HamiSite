import { layoutSchema, type Layout } from "./schema";

/**
 * Today's homepage as layout data (spec 049 FR-004). Served whenever nothing is published or
 * the stored layout cannot be read (FR-051), and copied into the first saved draft — so the
 * site looks exactly as it did before the feature until the owner publishes a change.
 * Built-ins carry no frame props (full width, natural height, no spacing, no style), which
 * SectionFrame renders as the bare component.
 */
const builtin = (type: string, id: string, label: string) => ({ type, props: { id, label } });

export const DEFAULT_HOME_LAYOUT: Layout = layoutSchema.parse({
  root: { props: { title: "صفحهٔ اصلی" } },
  content: [
    {
      type: "Hero",
      props: {
        id: "hero",
        label: "بخش اصلی (هیرو)",
        announcements: [
          {
            id: "ann-telegram",
            text: "کانال تلگرام — دریافت لیست روزانهٔ قیمت و موجودی",
            icon: "telegram",
            href: "https://t.me/HAMI_HAMRAH_ABBASI",
            enabled: true,
          },
        ],
      },
    },
    builtin("LegacyBlackFridayVideo", "bf-video", "ویدیوی بلک‌فرایدی"),
    builtin("LegacyBlackFriday", "bf-banner", "بنر بلک‌فرایدی"),
    builtin("FeaturedProducts", "featured", "محصولات ویژه"),
    builtin("BrandFilm", "brand-film", "فیلم برند"),
    builtin("DiscountedProducts", "discounted", "محصولات تخفیف‌دار"),
    builtin("CategoryHub", "categories", "دسته‌بندی‌ها"),
    builtin("BrandShowcase", "brands", "برندها"),
    builtin("AssemblyBand", "closing", "بخش پایانی"),
  ],
});
