"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * Hides an item the moment it leaves its schedule (spec 049 FR-050). The server already
 * filtered at render time; this covers a cached page served after `endsAt`, and a page left
 * open across `startsAt`/`endsAt`. It renders children on the first pass so hydration matches.
 */
export function ScheduleGate({ startsAt, endsAt, children }: { startsAt?: string | null; endsAt?: string | null; children: ReactNode }) {
  const [live, setLive] = useState(true);
  const [tick, setTick] = useState(0); // re-arms the timer after each boundary (start, then end)

  useEffect(() => {
    const start = startsAt ? Date.parse(startsAt) : null;
    const end = endsAt ? Date.parse(endsAt) : null;
    const check = () => {
      const now = Date.now();
      setLive(!(start !== null && now < start) && !(end !== null && now >= end));
    };
    check();
    const next = [start, end].filter((t): t is number => t !== null && t > Date.now()).sort((a, b) => a - b)[0];
    // setTimeout caps at ~24.8 days; anything further away is re-checked on the next page load.
    if (next === undefined || next - Date.now() > 2 ** 31 - 1) return;
    const id = window.setTimeout(() => setTick((t) => t + 1), next - Date.now() + 50);
    return () => window.clearTimeout(id);
  }, [startsAt, endsAt, tick]);

  return live ? <>{children}</> : null;
}
