"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import useEmblaCarousel from "embla-carousel-react";
import Autoplay from "embla-carousel-autoplay";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Banner } from "@/lib/site-layout/schema";
import type { BadgeView } from "@/lib/site-layout/render-context";
import { BannerItem } from "./BannerItem";

type Item = { banner: Banner; badges: BadgeView[]; priority: boolean };

/**
 * Sliding banners (spec 049 FR-019, research R2): Embla in RTL, swipe + arrows + dots,
 * autoplay pauses on hover/focus and is never loaded for reduced-motion users. Broken or
 * expired slides drop out of the rotation.
 */
export function BannerCarousel({
  items,
  autoplay,
  intervalSec,
  fill,
  label,
}: {
  items: Item[];
  autoplay: boolean;
  intervalSec: number;
  fill: boolean;
  label: string;
}) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [plugins, setPlugins] = useState<ReturnType<typeof Autoplay>[]>([]);
  useEffect(() => {
    if (!autoplay || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Hover/focus pausing is handled on the whole region below: Embla only watches the viewport, not the controls.
    setPlugins([Autoplay({ delay: intervalSec * 1000, stopOnInteraction: false })]);
  }, [autoplay, intervalSec]);

  const live = items.filter((i) => !gone.has(i.banner.id));
  const [emblaRef, embla] = useEmblaCarousel({ direction: "rtl", loop: live.length > 1 }, plugins);
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!embla) return;
    const on = () => setSelected(embla.selectedScrollSnap());
    on();
    embla.on("select", on).on("reInit", on);
    return () => {
      embla.off("select", on).off("reInit", on);
    };
  }, [embla]);

  const drop = useCallback((id: string) => setGone((prev) => new Set(prev).add(id)), []);

  // Paused while the pointer is over, or keyboard focus is inside, any part of the carousel (WCAG 2.2.2).
  const hovered = useRef(false);
  const focused = useRef(false);
  const sync = () => {
    const autoplayPlugin = embla?.plugins().autoplay;
    if (!autoplayPlugin) return;
    if (hovered.current || focused.current) autoplayPlugin.stop();
    else autoplayPlugin.play();
  };

  if (live.length === 0) return null;
  const count = live.length.toLocaleString("fa-IR");

  return (
    <div
      className="bn-carousel"
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onMouseEnter={() => ((hovered.current = true), sync())}
      onMouseLeave={() => ((hovered.current = false), sync())}
      onFocus={() => ((focused.current = true), sync())}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return; // focus moved within the carousel
        focused.current = false;
        sync();
      }}
    >
      <div className="bn-carousel__viewport" ref={emblaRef}>
        <div className="bn-carousel__track">
          {live.map(({ banner, badges, priority }, i) => (
            <div
              className="bn-carousel__slide"
              key={banner.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`بنر ${(i + 1).toLocaleString("fa-IR")} از ${count}`}
            >
              <BannerItem banner={banner} badges={badges} fill={fill} priority={priority} onGone={() => drop(banner.id)} />
            </div>
          ))}
        </div>
      </div>
      {live.length > 1 ? (
        <div className="bn-carousel__controls">
          {/* RTL: "previous" sits on the right and points right. */}
          <button type="button" className="bn-carousel__btn sf-focus" onClick={() => embla?.scrollPrev()} aria-label="بنر قبلی">
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
          {/* 44px dots fit a 360px phone up to five; beyond that a counter takes their place. */}
          {live.length <= 5 ? (
            live.map(({ banner }, i) => (
              <button
                type="button"
                key={banner.id}
                className="bn-carousel__dot sf-focus"
                onClick={() => embla?.scrollTo(i)}
                aria-label={`بنر ${(i + 1).toLocaleString("fa-IR")} از ${count}`}
                aria-current={i === selected}
              />
            ))
          ) : (
            <span className="bn__body" aria-live="polite">
              {(selected + 1).toLocaleString("fa-IR")} از {count}
            </span>
          )}
          <button type="button" className="bn-carousel__btn sf-focus" onClick={() => embla?.scrollNext()} aria-label="بنر بعدی">
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
