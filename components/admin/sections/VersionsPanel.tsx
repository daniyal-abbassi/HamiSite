"use client";

import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { apiGet, apiMutate } from "@/lib/api-client";
import { apiErrorToFa } from "@/lib/api-error-fa";

type Version = { id: number; source: "PUBLISH" | "RESTORE"; summary: string | null; createdAt: string; restoredFromId: number | null };

const when = (iso: string) =>
  new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** The newest 20 published versions with one-step restore (spec 049 FR-041, SC-009). */
export function VersionsPanel({ rev, onChanged }: { rev: number; onChanged: () => Promise<void> }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    apiGet<Version[]>("/api/admin/layouts/home/versions")
      .then(setVersions)
      .catch((e) => setError(apiErrorToFa(e)));
  }, [rev]);

  const restore = async (v: Version) => {
    if (!window.confirm(`نسخهٔ «${v.summary ?? when(v.createdAt)}» بازگردانده و همین حالا منتشر شود؟`)) return;
    setBusy(v.id);
    setError(null);
    try {
      await apiMutate("POST", `/api/admin/layouts/home/versions/${v.id}/restore`, { expectedRev: rev });
      await onChanged();
    } catch (e) {
      setError(apiErrorToFa(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="versions-title" className="rounded-2xl border border-line p-4">
      <h2 id="versions-title" className="mb-3 flex items-center gap-2 text-base font-black leading-7">
        <History aria-hidden="true" className="size-5" /> نسخه‌های منتشرشده
      </h2>
      {error ? <p role="alert" className="mb-2 text-sm leading-6 text-destructive">{error}</p> : null}
      {versions === null ? (
        <div className="h-24 animate-pulse rounded-xl bg-foreground/5" />
      ) : versions.length === 0 ? (
        <p className="text-sm leading-7 text-muted-foreground">هنوز چیزی منتشر نشده است؛ صفحهٔ فعلی سایت نمایش داده می‌شود.</p>
      ) : (
        <ol className="space-y-2">
          {versions.map((v, i) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-foreground/5 p-3">
              <div className="min-w-0">
                <p className="text-sm font-bold leading-6">
                  {v.summary ?? (v.source === "RESTORE" ? "بازگردانی" : "انتشار")}
                  {i === 0 ? <span className="ms-2 rounded-full bg-foreground/10 px-2 text-xs leading-6">در حال نمایش</span> : null}
                </p>
                <p className="text-xs leading-6 text-muted-foreground">{when(v.createdAt)}</p>
              </div>
              {i > 0 ? (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-bold leading-6 hover:bg-foreground/5 disabled:opacity-50"
                  onClick={() => restore(v)}
                  disabled={busy !== null}
                >
                  {busy === v.id ? "در حال بازگردانی…" : "بازگردانی"}
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
