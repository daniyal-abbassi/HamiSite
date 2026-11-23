import type { BadgeView, RenderContext } from "@/lib/site-layout/render-context";
import { fontStack } from "@/lib/site-layout/fonts";
import "./sections.css";

/** Badge chips (spec 049 FR-038/039). Owner colours are validated pairs; unknown or inactive ids render nothing. */
export function BadgeChips({ badges, className }: { badges: BadgeView[]; className?: string }) {
  if (badges.length === 0) return null;
  return (
    <ul className={className ? `sbadges ${className}` : "sbadges"} aria-label="برچسب‌ها">
      {badges.map((b) => (
        <li key={b.id} className="sbadge" style={{ background: b.bgColor, color: b.textColor, fontFamily: fontStack(b.font) }}>
          {b.text}
        </li>
      ))}
    </ul>
  );
}

export function SectionBadges({ ids, ctx }: { ids: number[]; ctx: RenderContext }) {
  const badges = ids.map((id) => ctx.badges[id]).filter((b): b is BadgeView => !!b);
  return <BadgeChips badges={badges} />;
}
