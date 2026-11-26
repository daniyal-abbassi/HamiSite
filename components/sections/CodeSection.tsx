"use client";

import { useEffect, useRef, useState } from "react";

const HEIGHTS = { compact: 288, standard: 448, tall: 640 } as const;

/**
 * Owner code in an isolated frame (spec 049 FR-030/031/033, research R7). The document comes
 * from /api/embed/code/… with its own sandbox CSP; the iframe has no allow-same-origin and no
 * allow-top-navigation, so it gets an opaque origin: no shop cookies, storage, DOM or
 * redirects. NEVER add those two tokens.
 */
export function CodeSection({
  id,
  label,
  height,
  maxHeight,
  draft,
}: {
  id: string;
  label: string;
  height: "compact" | "standard" | "tall" | "natural";
  maxHeight: number;
  draft: boolean;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const fixed = height !== "natural" ? HEIGHTS[height] : null;
  const [auto, setAuto] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const answered = useRef(false);

  useEffect(() => {
    if (fixed !== null) return;
    const onMessage = (event: MessageEvent) => {
      // Only this frame's own window may size it; the opaque origin means checking the source, not the origin.
      if (event.source !== ref.current?.contentWindow) return;
      const data = event.data as { type?: unknown; h?: unknown };
      if (data?.type !== "hami-embed-height" || typeof data.h !== "number" || !Number.isFinite(data.h)) return;
      answered.current = true;
      setAuto(Math.max(0, Math.min(maxHeight, Math.ceil(data.h))));
    };
    window.addEventListener("message", onMessage);
    // The frame may have reported before this listener existed (it loads during hydration): ask again.
    ref.current?.contentWindow?.postMessage({ type: "hami-embed-measure" }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, [fixed, maxHeight]);

  if (failed && auto === null) return null;
  const src = `/api/embed/code/${encodeURIComponent(id)}?key=home${draft ? "&draft=1" : ""}`;
  return (
    <iframe
      ref={ref}
      className="sec-code"
      src={src}
      title={label || "محتوای سفارشی"}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
      loading="lazy"
      referrerPolicy="no-referrer"
      style={{ height: fixed ?? auto ?? Math.min(maxHeight, 240) }}
      onError={() => setFailed(true)}
      // Lazy frames load on scroll, so the "never answered" timer starts at load, not at mount.
      onLoad={() => {
        if (fixed === null) ref.current?.contentWindow?.postMessage({ type: "hami-embed-measure" }, "*");
        if (fixed === null) window.setTimeout(() => !answered.current && setFailed(true), 10_000);
      }}
    />
  );
}
