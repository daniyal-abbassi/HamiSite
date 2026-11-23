"use client";

import { useEffect, useState } from "react";

type Countdown = { target: string; onZero: "hide-banner" | "hide-countdown" | "message"; message?: string | null };

const fa = (n: number) => n.toLocaleString("fa-IR", { minimumIntegerDigits: 2, useGrouping: false });

/**
 * Generalised from BlackFridayBanner's countdown (spec 049 FR-027): null until mounted so
 * server and client markup match, Persian digits, never negative, and the owner's on-zero
 * behaviour once the target passes.
 */
export function BannerCountdown({ countdown, onHideBanner }: { countdown: Countdown; onHideBanner: () => void }) {
  const target = Date.parse(countdown.target);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const left = now === null ? null : Math.max(0, target - now);
  const done = left === 0;

  useEffect(() => {
    if (done && countdown.onZero === "hide-banner") onHideBanner();
  }, [done, countdown.onZero, onHideBanner]);

  if (left === null) return <span className="bn__countdown" aria-hidden="true">&nbsp;</span>;
  if (done) {
    return countdown.onZero === "message" && countdown.message ? <span className="bn__body">{countdown.message}</span> : null;
  }

  const s = Math.floor(left / 1000);
  const days = Math.floor(s / 86400);
  const hms = `${fa(Math.floor((s % 86400) / 3600))}:${fa(Math.floor((s % 3600) / 60))}:${fa(s % 60)}`;
  return (
    <span className="bn__countdown" role="timer" aria-live="off">
      {days > 0 ? `${days.toLocaleString("fa-IR")} روز و ` : ""}
      <span dir="ltr">{hms}</span>
    </span>
  );
}
