"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ApiClientError, apiDelete, apiGet, apiMutate, apiPatch, apiPost } from "@/lib/api-client";
import { apiErrorToFa } from "@/lib/api-error-fa";
import { contrastRatio, formatRatio, nearestPassing } from "@/lib/site-layout/contrast";
import { COLOR_RE } from "@/lib/site-layout/schema";
import { fontStack } from "@/lib/site-layout/fonts";
import { colorField, dateTimeField, fontField, formatTehran, loadBadges } from "./fields";

type Badge = {
  id: number;
  text: string;
  textColor: string;
  bgColor: string;
  font: string | null;
  startsAt: string | null;
  endsAt: string | null;
  usage: { products: number; sections: number };
};
type Form = { text: string; textColor: string | null; bgColor: string | null; font: string | null; startsAt: string | null; endsAt: string | null };
type Suggestion = { id: number; name: string; englishName: string | null; slug: string };

const EMPTY: Form = { text: "", textColor: "#FFFFFF", bgColor: "#640211", font: null, startsAt: null, endsAt: null };
const btn = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-line px-3 text-sm leading-6 hover:bg-foreground/5 disabled:opacity-50";

// The shared Puck field renderers double as plain form controls here.
const TextColor = colorField("رنگ متن").render;
const BgColor = colorField("رنگ زمینه").render;
const Font = fontField("فونت (اختیاری)").render;
const Starts = dateTimeField("شروع نمایش").render;
const Ends = dateTimeField("پایان نمایش").render;
const fieldProps = { field: {} as never, name: "", id: "" };

/** Reusable badges and labels (spec 049 US6). */
export function BadgesAdminClient() {
  const [badges, setBadges] = useState<Badge[] | null>(null);
  const [editing, setEditing] = useState<Badge | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = () =>
    apiGet<Badge[]>("/api/admin/badges")
      .then((list) => {
        setBadges(list);
        void loadBadges(true);
      })
      .catch((e) => setError(apiErrorToFa(e)));
  useEffect(() => {
    void reload();
  }, []);

  useEffect(() => {
    if (!query.trim()) return setSuggestions([]);
    const t = setTimeout(() => {
      apiGet<Suggestion[]>(`/api/admin/products/suggest?q=${encodeURIComponent(query.trim())}`).then(setSuggestions).catch(() => setSuggestions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const open = (b: Badge | "new") => {
    setEditing(b);
    setError(null);
    setNotice(null);
    setQuery("");
    setForm(b === "new" ? EMPTY : { text: b.text, textColor: b.textColor, bgColor: b.bgColor, font: b.font, startsAt: b.startsAt, endsAt: b.endsAt });
  };

  const ratio = form.textColor && form.bgColor && COLOR_RE.test(form.textColor) && COLOR_RE.test(form.bgColor) ? contrastRatio(form.textColor, form.bgColor) : null;
  const readable = ratio !== null && ratio >= 4.5;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (editing === "new") await apiPost("/api/admin/badges", form);
      else if (editing) await apiPatch(`/api/admin/badges/${editing.id}`, form);
      setEditing(null);
      await reload();
    } catch (e) {
      setError(apiErrorToFa(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (b: Badge) => {
    try {
      await apiDelete(`/api/admin/badges/${b.id}`);
    } catch (e) {
      if (!(e instanceof ApiClientError && e.status === 409)) return setError(apiErrorToFa(e));
      const usage = (e.details as { usage: Badge["usage"] }).usage;
      const msg = `برچسب «${b.text}» روی ${usage.products.toLocaleString("fa-IR")} محصول و ${usage.sections.toLocaleString("fa-IR")} بخش استفاده شده است. از همه‌جا برداشته و حذف شود؟`;
      if (!window.confirm(msg)) return;
      try {
        await apiDelete(`/api/admin/badges/${b.id}?confirm=1`);
      } catch (e2) {
        return setError(apiErrorToFa(e2));
      }
    }
    await reload();
  };

  const attach = async (product: Suggestion) => {
    if (!editing || editing === "new") return;
    try {
      const current = await apiGet<{ badgeIds?: number[] }>(`/api/admin/products/${product.id}`);
      const ids = current.badgeIds ?? [];
      if (ids.includes(editing.id)) return setNotice("این برچسب از قبل روی این محصول است.");
      await apiMutate("PUT", `/api/admin/products/${product.id}/badges`, { badgeIds: [...ids, editing.id] });
      setNotice(`برچسب به «${product.englishName || product.name}» اضافه شد.`);
      setQuery("");
      await reload();
    } catch (e) {
      setError(apiErrorToFa(e));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => open("new")}>
          <Plus aria-hidden="true" className="size-4" /> برچسب تازه
        </Button>
      </div>
      {error && !editing ? <p role="alert" className="text-sm leading-6 text-destructive">{error}</p> : null}
      {badges === null ? (
        <div className="h-32 animate-pulse rounded-2xl bg-foreground/5" />
      ) : badges.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line p-8 text-center">
          <Tag aria-hidden="true" className="mx-auto mb-2 size-6 text-muted-foreground" />
          <p className="text-sm leading-7">هنوز برچسبی نساخته‌اید. برچسب‌هایی مانند «جدید» یا «حراج» را یک بار بسازید و روی بنرها، بخش‌ها و محصولات بگذارید.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {badges.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line p-4">
              <div className="min-w-0 space-y-1">
                <span className="inline-block rounded-full px-3 text-sm font-bold leading-7" style={{ background: b.bgColor, color: b.textColor, fontFamily: fontStack(b.font) }}>
                  {b.text}
                </span>
                <p className="text-xs leading-6 text-muted-foreground">
                  {b.usage.products.toLocaleString("fa-IR")} محصول · {b.usage.sections.toLocaleString("fa-IR")} بخش
                  {b.endsAt ? ` · تا ${formatTehran(b.endsAt)}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className={btn} onClick={() => open(b)} aria-label={`ویرایش ${b.text}`}>
                  <Pencil aria-hidden="true" className="size-4" />
                </button>
                <button type="button" className={btn} onClick={() => remove(b)} aria-label={`حذف ${b.text}`}>
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "برچسب تازه" : "ویرایش برچسب"}>
        <div className="mt-4 space-y-1">
          <label className="mb-3 block">
            <span className="mb-1 block text-xs font-bold leading-6 text-muted-foreground">متن (تا ۲۴ نویسه)</span>
            <input className="min-h-11 w-full rounded-lg border border-line bg-background px-3 text-sm" maxLength={24} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          </label>
          <TextColor {...fieldProps} value={form.textColor} onChange={(v) => setForm({ ...form, textColor: v })} />
          <BgColor {...fieldProps} value={form.bgColor} onChange={(v) => setForm({ ...form, bgColor: v })} />
          {ratio !== null ? (
            <p className={`mb-3 flex flex-wrap items-center gap-2 text-sm leading-7 ${readable ? "text-muted-foreground" : "text-destructive"}`} role="status">
              خوانایی: {formatRatio(ratio)} {readable ? "— کافی است" : "— کافی نیست (دست‌کم ۴٫۵ به ۱)"}
              {!readable && form.textColor && form.bgColor ? (
                <button type="button" className={btn} onClick={() => setForm({ ...form, textColor: nearestPassing(form.textColor!, form.bgColor!, 4.5) ?? form.textColor })}>
                  اعمال رنگ پیشنهادی
                </button>
              ) : null}
            </p>
          ) : null}
          <Font {...fieldProps} value={form.font} onChange={(v) => setForm({ ...form, font: v })} />
          <Starts {...fieldProps} value={form.startsAt} onChange={(v) => setForm({ ...form, startsAt: v })} />
          <Ends {...fieldProps} value={form.endsAt} onChange={(v) => setForm({ ...form, endsAt: v })} />
          <p className="mb-3">
            <span className="mb-1 block text-xs font-bold leading-6 text-muted-foreground">پیش‌نمایش</span>
            <span className="inline-block rounded-full px-3 text-sm font-bold leading-7" style={{ background: form.bgColor ?? undefined, color: form.textColor ?? undefined, fontFamily: fontStack(form.font) }}>
              {form.text || "برچسب"}
            </span>
          </p>

          {editing && editing !== "new" ? (
            <div className="mb-3 border-t border-line pt-3">
              <label className="block">
                <span className="mb-1 block text-xs font-bold leading-6 text-muted-foreground">افزودن به محصول</span>
                <input className="min-h-11 w-full rounded-lg border border-line bg-background px-3 text-sm" placeholder="نام محصول را بنویسید" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              {suggestions.length ? (
                <ul className="mt-2 space-y-1">
                  {suggestions.map((p) => (
                    <li key={p.id}>
                      <button type="button" className={`${btn} w-full justify-start`} onClick={() => attach(p)}>
                        {p.englishName || p.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {notice ? <p role="status" className="mt-2 text-sm leading-6 text-muted-foreground">{notice}</p> : null}
            </div>
          ) : null}

          {error ? <p role="alert" className="mb-2 text-sm leading-6 text-destructive">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              انصراف
            </Button>
            <Button onClick={submit} loading={busy} disabled={!form.text.trim() || !readable}>
              ذخیره
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
