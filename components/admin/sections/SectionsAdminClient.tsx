"use client";

import dynamic from "next/dynamic";

/** The Puck editor is browser-only and heavy: load it on this route alone (spec 049 SC-007). */
export const SectionsAdminClient = dynamic(() => import("./SectionsEditor").then((m) => m.SectionsEditor), {
  ssr: false,
  loading: () => <div className="h-[70dvh] animate-pulse rounded-2xl bg-foreground/5" aria-busy="true" />,
});
