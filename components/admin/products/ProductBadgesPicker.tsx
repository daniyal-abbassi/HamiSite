"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { apiGet, apiMutate } from "@/lib/api-client";
import { apiErrorToFa } from "@/lib/api-error-fa";
import type { BadgeView } from "@/lib/site-layout/render-context";

const MAX = 5;
const btn = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-line px-3 text-sm leading-6 hover:bg-foreground/5 disabled:opacity-50";

/**
 * Product badges (spec 049 FR-039): an ordered set of up to 5; product cards show the first 2
 * active ones. Saves on its own, so the rest of the product form is untouched.
 */
export function ProductBadgesPicker({ productId }: { productId: number }) {
  const [all, setAll] = useState<BadgeView[]>([]);
  const [ids, setIds] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    apiGet<BadgeView[]>("/api/admin/badges").then(setAll).catch(() => setAll([]));
    apiGet<{ badgeIds?: number[] }>(`/api/admin/products/${productId}`)
      .then((p) => setIds(p.badgeIds ?? []))
      .catch(() => setIds([]));
  }, [productId]);

  const save = async (next: number[]) => {
    setBusy(true);
    setMessage(null);
    try {
      await apiMutate("PUT", `/api/admin/products/${productId}/badges`, { badgeIds: next });
      setIds(next);
      setMessage({ ok: true, text: "برچسب‌ها ذخیره شد." });
    } catch (e) {
      setMessage({ ok: false, text: apiErrorToFa(e) });
    } finally {
      setBusy(false);
    }
  };

  if (ids === null) return <div className="h-16 animate-pulse rounded-xl bg-foreground/5" />;
  const byId = new Map(all.map((b) => [b.id, b]));
  const available = all.filter((b) => !ids.includes(b.id));
  const move = (i: number, d: number) => {
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    void save(next);
  };

  return (
    <div className="space-y-3">
      {all.length === 0 ? (
        <p className="text-sm leading-7 text-muted-foreground">هنوز برچسبی ساخته نشده است. از صفحهٔ «برچسب‌ها» بسازید.</p>
      ) : null}
      {ids.length ? (
        <ol className="space-y-2" aria-label="برچسب‌های این محصول (به ترتیب نمایش)">
          {ids.map((id, i) => {
            const b = byId.get(id);
            return (
              <li key={id} className="flex flex-wrap items-center gap-2">
                <span className="rounded-full px-3 text-xs font-bold leading-7" style={b ? { background: b.bgColor, color: b.textColor } : undefined}>
                  {b?.text ?? "برچسب حذف‌شده"}
                </span>
                {i < 2 ? <span className="text-xs leading-6 text-muted-foreground">روی کارت محصول</span> : null}
                <button type="button" className={btn} onClick={() => move(i, -1)} disabled={busy || i === 0} aria-label="انتقال به بالا">
                  <ArrowUp aria-hidden="true" className="size-4" />
                </button>
                <button type="button" className={btn} onClick={() => move(i, 1)} disabled={busy || i === ids.length - 1} aria-label="انتقال به پایین">
                  <ArrowDown aria-hidden="true" className="size-4" />
                </button>
                <button type="button" className={btn} onClick={() => save(ids.filter((x) => x !== id))} disabled={busy} aria-label={`برداشتن ${b?.text ?? "برچسب"}`}>
                  <X aria-hidden="true" className="size-4" />
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}
      {available.length && ids.length < MAX ? (
        <label className="block text-sm leading-7">
          <span className="mb-1 block text-xs font-bold text-muted-foreground">افزودن برچسب (حداکثر {MAX.toLocaleString("fa-IR")})</span>
          <select
            className="min-h-11 w-full rounded-lg border border-line bg-background px-3 text-sm"
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && save([...ids, Number(e.target.value)])}
          >
            <option value="">انتخاب برچسب…</option>
            {available.map((b) => (
              <option key={b.id} value={b.id}>
                {b.text}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {message ? (
        <p role={message.ok ? "status" : "alert"} className={`text-sm leading-6 ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
