"use client";

import { useEffect, useState } from "react";
import type { Media } from "@/lib/site-layout/schema";

/**
 * One banner's media (spec 049 FR-017/036/050): a separate phone source when given, space
 * reserved by aspect-ratio before load, and on a load error the item reports itself broken so
 * the parent can drop it — shoppers never see a broken frame.
 */
export function BannerMedia({
  media,
  mobileMedia,
  alt,
  fill,
  priority,
  onBroken,
}: {
  media: Media;
  mobileMedia?: Media | null;
  alt: string;
  fill?: boolean;
  priority?: boolean;
  onBroken?: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduceMotion(q.matches);
    const on = () => setReduceMotion(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);

  if (broken) return null;
  const fail = () => {
    setBroken(true);
    onBroken?.();
  };
  const ratio = (m: Media) => `${m.width} / ${m.height}`;

  if (media.kind === "video") {
    // A phone-specific cut, when present, is a second element shown only below lg (no JS source switching).
    const video = (m: Media, className: string) => (
      <video
        className={`bn__media ${className}`}
        style={fill ? undefined : { aspectRatio: ratio(m) }}
        src={m.url}
        poster={m.poster ?? undefined}
        muted
        loop
        playsInline
        autoPlay={!reduceMotion}
        preload={priority ? "auto" : "metadata"}
        aria-label={alt}
        onError={fail}
      />
    );
    if (mobileMedia?.kind === "video") {
      return (
        <>
          {video(media, "max-lg:hidden")}
          {video(mobileMedia, "lg:hidden")}
        </>
      );
    }
    return video(media, "");
  }

  return (
    <picture style={{ display: "contents" }}>
      {mobileMedia?.kind === "image" ? <source media="(max-width: 1023px)" srcSet={mobileMedia.url} width={mobileMedia.width} height={mobileMedia.height} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- owner uploads are served by our own route, already sized */}
      <img
        className="bn__media"
        src={media.url}
        alt={alt}
        width={media.width}
        height={media.height}
        style={fill ? undefined : { aspectRatio: ratio(media), blockSize: "auto" }}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        onError={fail}
      />
    </picture>
  );
}
