"use client";

import dynamic from "next/dynamic";

/**
 * Embla and its autoplay plugin load only on pages that actually render a carousel (SC-007).
 * next/dynamic has to live in a client component: called from a server component it does
 * not split the client bundle. Still server-rendered, so there is no layout shift.
 */
export const LazyBannerCarousel = dynamic(() => import("./BannerCarousel").then((m) => m.BannerCarousel));
