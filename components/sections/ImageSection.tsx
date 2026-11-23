import Link from "next/link";
import type { SectionOf } from "@/lib/site-layout/schema";
import { BannerMedia } from "./BannerMedia";

/** A standalone image section (spec 049 US4-2): no banner text or controls; hidden on load error. */
export function ImageSection({ section }: { section: SectionOf<"Image">["props"] }) {
  const fill = section.height !== "natural";
  const media = <BannerMedia media={section.media} alt={section.alt} fill={fill} />;
  const className = `sec-image sf-focus${fill ? " bn--fill bn" : ""}`;
  if (!section.href) return <div className={className}>{media}</div>;
  return section.href.startsWith("/") ? (
    <Link href={section.href} className={className} aria-label={section.alt}>
      {media}
    </Link>
  ) : (
    <a href={section.href} target="_blank" rel="noopener noreferrer" className={className} aria-label={section.alt}>
      {media}
    </a>
  );
}
