"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Banner } from "@/lib/site-layout/schema";
import type { BadgeView } from "@/lib/site-layout/render-context";
import { styleVars } from "@/lib/site-layout/style-vars";
import { CUSTOM_TREATMENT, treatmentById } from "@/lib/site-layout/treatments";
import { BannerMedia } from "./BannerMedia";
import { BannerCountdown } from "./BannerCountdown";
import { BadgeChips } from "./SectionBadges";
import { ScheduleGate } from "./ScheduleGate";

/** One banner (spec 049 FR-017/020/027). Hides itself on broken media or a "hide-banner" countdown. */
export function BannerItem({
  banner,
  badges,
  fill,
  priority,
  onGone,
}: {
  banner: Banner;
  badges: BadgeView[];
  fill?: boolean;
  priority?: boolean;
  onGone?: () => void;
}) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  const hide = () => {
    setGone(true);
    onGone?.();
  };

  const custom = banner.treatment === CUSTOM_TREATMENT;
  const preset = treatmentById(banner.treatment);
  const overlay = custom ? banner.overlay : preset.overlay;
  const style: CSSProperties = {
    ...styleVars(banner.style),
    ...(custom ? {} : { "--s-text": preset.text }),
    ...(overlay ? { "--bn-overlay": overlay } : {}),
  } as CSSProperties;

  const hasText = banner.textPosition !== "none" && !!(banner.headline || banner.body || banner.ctaLabel || banner.countdown);
  const inner = (
    <>
      <BannerMedia media={banner.media} mobileMedia={banner.mobileMedia} alt={banner.alt} fill={fill} priority={priority} onBroken={hide} />
      {hasText ? <span className={`bn__overlay bn__overlay--${banner.textPosition}`} aria-hidden="true" /> : null}
      {badges.length ? <BadgeChips badges={badges} className="bn__badges" /> : null}
      {hasText ? (
        <span className={`bn__text bn__text--${banner.textPosition}`}>
          {banner.headline ? <span className="bn__headline">{banner.headline}</span> : null}
          {banner.body ? <span className="bn__body">{banner.body}</span> : null}
          {banner.countdown ? <BannerCountdown countdown={banner.countdown} onHideBanner={hide} /> : null}
          {banner.ctaLabel ? (
            <span className="bn__cta">
              {banner.ctaLabel}
              <ArrowLeft aria-hidden="true" className="size-4" />
            </span>
          ) : null}
        </span>
      ) : null}
    </>
  );

  const className = `bn sf-focus${fill ? " bn--fill" : ""}`;
  const label = banner.headline || banner.alt;
  const body = !banner.href ? (
    <div className={className} style={style}>
      {inner}
    </div>
  ) : banner.href.startsWith("/") ? (
    <Link href={banner.href} className={className} style={style} aria-label={label}>
      {inner}
    </Link>
  ) : (
    <a href={banner.href} target="_blank" rel="noopener noreferrer" className={className} style={style} aria-label={label}>
      {inner}
    </a>
  );

  return banner.startsAt || banner.endsAt ? (
    <ScheduleGate startsAt={banner.startsAt} endsAt={banner.endsAt}>
      {body}
    </ScheduleGate>
  ) : (
    body
  );
}
