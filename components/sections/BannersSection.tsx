import type { CSSProperties } from "react";
import type { SectionOf } from "@/lib/site-layout/schema";
import type { BadgeView, RenderContext } from "@/lib/site-layout/render-context";
import { BannerItem } from "./BannerItem";
import { LazyBannerCarousel as BannerCarousel } from "./LazyBannerCarousel";

type Props = SectionOf<"Banners">["props"];

const badgesFor = (ids: number[], ctx?: RenderContext) =>
  ctx ? ids.map((id) => ctx.badges[id]).filter((b): b is BadgeView => !!b) : [];

/** Banner group (spec 049 FR-018): single, grid (2–3 across, swipeable on phones), stacked or carousel. */
export function BannersSection({ section, ctx }: { section: Props; ctx?: RenderContext }) {
  const items = section.items.map((banner, i) => ({ banner, badges: badgesFor(banner.badgeIds, ctx), priority: i === 0 }));
  const fill = section.height !== "natural";

  if (section.display === "carousel" && items.length > 1) {
    return <BannerCarousel items={items} autoplay={section.autoplay} intervalSec={section.intervalSec} fill={fill} label={section.label || "بنرها"} />;
  }
  if (section.display === "single" || items.length === 1) {
    const [first] = items;
    return <BannerItem banner={first.banner} badges={first.badges} fill={fill} priority />;
  }
  const cols = Math.min(3, items.length);
  return (
    <div
      className={`bn-group bn-group--${section.display === "grid" ? "grid" : "stacked"}`}
      style={{ "--bn-cols": cols } as CSSProperties}
      role="list"
      aria-label={section.label || "بنرها"}
    >
      {items.map(({ banner, badges }) => (
        <div role="listitem" key={banner.id}>
          <BannerItem banner={banner} badges={badges} fill={fill} />
        </div>
      ))}
    </div>
  );
}
