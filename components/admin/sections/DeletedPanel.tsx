"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { apiGet, apiMutate } from "@/lib/api-client";
import { apiErrorToFa } from "@/lib/api-error-fa";

type Deleted = { id: number; sectionId: string; type: string; label: string; deletedAt: string };

const when = (iso: string) =>
  new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** Sections removed from a saved draft, restorable for 30 days (spec 049 FR-003). */
export function DeletedPanel({ rev, onChanged }: { rev: number; onChanged: () => Promise<void> }) {
  const [rows, setRows] = useState<Deleted[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    apiGet<Deleted[]>("/api/admin/layouts/home/deleted")
      .then(setRows)
      .catch((e) => setError(apiErrorToFa(e)));
  }, [rev]);

  const restore = async (row: Deleted) => {
    setBusy(row.id);
    setError(null);
    try {
      await apiMutate("POST", `/api/admin/layouts/home/deleted/${row.id}/restore`, { expectedRev: rev });
      await onChanged();
    } catch (e) {
      setError(apiErrorToFa(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="deleted-title" className="rounded-2xl border border-line p-4">
      <h2 id="deleted-title" className="mb-3 flex items-center gap-2 text-base font-black leading-7">
        <Trash2 aria-hidden="true" className="size-5" /> حذف‌شده‌های اخیر
      </h2>
      {error ? <p role="alert" className="mb-2 text-sm leading-6 text-destructive">{error}</p> : null}
      {rows === null ? (
        <div className="h-24 animate-pulse rounded-xl bg-foreground/5" />
      ) : rows.length === 0 ? (
        <p className="text-sm leading-7 text-muted-foreground">بخش حذف‌شده‌ای وجود ندارد. بخش‌های حذف‌شده تا ۳۰ روز اینجا می‌مانند.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-foreground/5 p-3">
              <div className="min-w-0">
                <p className="text-sm font-bold leading-6">{row.label || row.type}</p>
                <p className="text-xs leading-6 text-muted-foreground">{when(row.deletedAt)}</p>
              </div>
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-bold leading-6 hover:bg-foreground/5 disabled:opacity-50"
                onClick={() => restore(row)}
                disabled={busy !== null}
              >
                {busy === row.id ? "در حال بازگردانی…" : "بازگردانی"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
