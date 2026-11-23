"use client";

import { useEffect, useId, useState } from "react";
import { HexAlphaColorPicker } from "react-colorful";
import { DayPicker } from "react-day-picker/persian";
import { ImagePlus, Trash2, Upload, X } from "lucide-react";
import type { CustomField } from "@puckeditor/core";
import { apiGet, apiPostForm } from "@/lib/api-client";
import { apiErrorToFa } from "@/lib/api-error-fa";
import { COLOR_RE, type Media } from "@/lib/site-layout/schema";
import type { BadgeView } from "@/lib/site-layout/render-context";
import "react-day-picker/style.css";

/**
 * Custom Puck fields for the section manager (spec 049). Each returns a Puck `custom` field.
 * Controls are ≥44px, labelled in Persian, and keyboard-operable.
 */

const control = "min-h-11 w-full rounded-lg border border-line bg-background px-3 text-sm leading-6 text-foreground";
const smallBtn = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-line px-3 text-sm leading-6 hover:bg-foreground/5 disabled:opacity-50";

function Label({ label, htmlFor }: { label: string; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-bold leading-6 text-muted-foreground">
      {label}
    </label>
  );
}

/* ---------------------------------------------------------------- colour */

const BRAND_SWATCHES = ["#640211", "#E5D3B3", "#110408", "#FFFFFF", "#140408", "#8E1B10"];
const RECENT_KEY = "hami.sections.recentColors";

function readRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? (JSON.parse(raw) as string[]).filter((c) => COLOR_RE.test(c)).slice(0, 8) : [];
  } catch {
    return [];
  }
}
function pushRecent(color: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([color, ...readRecent().filter((c) => c !== color)].slice(0, 8)));
  } catch {
    // private mode / blocked storage: recent colours are only a convenience
  }
}

function ColorInput({ label, value, onChange }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setDraft(value ?? ""), [value]);
  useEffect(() => setRecent(readRecent()), [open]);
  const commit = (c: string) => {
    const upper = c.toUpperCase();
    if (!COLOR_RE.test(upper)) return;
    onChange(upper);
    pushRecent(upper);
  };
  return (
    <div className="mb-3">
      <Label label={label} htmlFor={id} />
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="size-11 shrink-0 rounded-lg border border-line"
          style={{ background: value ?? "transparent" }}
          onClick={() => setOpen((o) => !o)}
          aria-label={`انتخاب ${label}`}
          aria-expanded={open}
        />
        <input
          id={id}
          dir="ltr"
          className={control}
          value={draft}
          placeholder="پیش‌فرض سایت"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => (draft.trim() === "" ? onChange(null) : COLOR_RE.test(draft.trim()) ? commit(draft.trim()) : setDraft(value ?? ""))}
        />
        {value ? (
          <button type="button" className={smallBtn} onClick={() => onChange(null)} aria-label={`پاک کردن ${label}`}>
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-2 space-y-2" dir="ltr">
          <HexAlphaColorPicker color={value ?? "#640211"} onChange={(c) => commit(c)} />
          <div className="flex flex-wrap gap-1" dir="rtl">
            {[...BRAND_SWATCHES, ...recent.filter((c) => !BRAND_SWATCHES.includes(c))].map((c) => (
              <button key={c} type="button" onClick={() => commit(c)} className="size-11 rounded-lg border border-line" style={{ background: c }} aria-label={`رنگ ${c}`} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const colorField = (label: string): CustomField<string | null> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <ColorInput label={label} value={value} onChange={onChange} />,
});

/* ------------------------------------------------------------------ font */

type FontOption = { ref: string; family: string; source: string; previewUrl: string | null; hasPersianDigits: boolean };
let fontCache: Promise<FontOption[]> | null = null;
const loadFonts = (fresh = false) => {
  if (fresh || !fontCache) fontCache = apiGet<FontOption[]>("/api/admin/fonts").catch(() => []);
  return fontCache;
};
const uploadFamily = (ref: string) => `hami-upload-${ref.slice(7)}`;
const cssFamily = (f: FontOption) => (f.source === "upload" ? uploadFamily(f.ref) : f.family);
const PREVIEW = "حامی همراه — ۰۱۲۳۴۵۶۷۸۹";

function FontInput({ label, value, onChange }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void }) {
  const id = useId();
  const [fonts, setFonts] = useState<FontOption[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [family, setFamily] = useState("");
  const [rights, setRights] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    void loadFonts().then((list) => {
      setFonts(list);
      for (const f of list) {
        if (f.source === "upload" && f.previewUrl) {
          // FontFace keeps previews local to this document; nothing is added to the storefront.
          const face = new FontFace(cssFamily(f), `url(${f.previewUrl})`);
          face.load().then((loaded) => document.fonts.add(loaded)).catch(() => undefined);
        }
      }
    });
  }, []);

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("family", family.trim());
      form.set("rightsConfirmed", rights ? "true" : "false");
      const created = await apiPostForm<{ ref: string }>("/api/admin/fonts", form);
      setFonts(await loadFonts(true));
      onChange(created.ref);
      setFile(null);
      setFamily("");
      setRights(false);
    } catch (e) {
      setError(apiErrorToFa(e));
    } finally {
      setUploading(false);
    }
  };

  const selected = fonts.find((f) => f.ref === value);
  return (
    <div className="mb-3">
      <Label label={label} htmlFor={id} />
      <select id={id} className={control} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">پیش‌فرض سایت</option>
        {fonts.map((f) => (
          <option key={f.ref} value={f.ref}>
            {f.family}
            {f.source === "upload" ? " (بارگذاری‌شده)" : f.source === "library" ? " (کتابخانه)" : ""}
          </option>
        ))}
      </select>
      <p className="mt-1 rounded-lg border border-line p-2 text-lg leading-8" style={{ fontFamily: selected ? `"${cssFamily(selected)}", var(--font-ui)` : undefined }}>
        {PREVIEW}
      </p>
      <details className="mt-2">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <Upload aria-hidden="true" className="size-4" /> بارگذاری فونت تازه
        </summary>
        <div className="mt-2 space-y-2">
          <input type="file" accept=".woff2,.woff,.ttf,.otf" className={control} onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="فایل فونت" />
          <input className={control} value={family} onChange={(e) => setFamily(e.target.value)} placeholder="نام فونت" aria-label="نام فونت" maxLength={40} />
          <label className="flex min-h-11 items-center gap-2 text-sm leading-6">
            <input type="checkbox" className="size-5" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            حق استفاده از این فونت در وب را دارم
          </label>
          <button type="button" className={smallBtn} disabled={!file || !family.trim() || !rights || uploading} onClick={upload}>
            {uploading ? "در حال بارگذاری…" : "بارگذاری"}
          </button>
          {error ? <p role="alert" className="text-sm leading-6 text-destructive">{error}</p> : null}
        </div>
      </details>
    </div>
  );
}

export const fontField = (label: string): CustomField<string | null> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <FontInput label={label} value={value} onChange={onChange} />,
});

/* ----------------------------------------------------------------- media */

async function measure(file: File, kind: "image" | "video"): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    if (kind === "image") {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { width: img.naturalWidth, height: img.naturalHeight };
    }
    const video = document.createElement("video");
    video.preload = "metadata";
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("video"));
    });
    return { width: video.videoWidth, height: video.videoHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function uploadMedia(file: File, purpose: "image" | "video" | "poster") {
  const kind = purpose === "video" ? "video" : "image";
  const { width, height } = await measure(file, kind).catch(() => {
    throw new Error(kind === "video" ? "ویدیو خوانده نشد. فرمت MP4 یا WebM انتخاب کنید." : "تصویر خوانده نشد. فرمت JPG، PNG، WebP یا AVIF انتخاب کنید.");
  });
  const form = new FormData();
  form.set("file", file);
  form.set("purpose", purpose);
  form.set("width", String(width));
  form.set("height", String(height));
  return apiPostForm<{ url: string; kind: "image" | "video"; width: number; height: number }>("/api/admin/site-media", form);
}

function MediaInput({ label, value, onChange, allowVideo }: { label: string; value: Media | null | undefined; onChange: (v: Media | null) => void; allowVideo: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined, purpose: "image" | "video" | "poster") => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const up = await uploadMedia(file, purpose);
      if (purpose === "poster" && value) onChange({ ...value, poster: up.url });
      else onChange({ kind: up.kind, url: up.url, width: up.width, height: up.height, poster: null });
    } catch (e) {
      setError(e instanceof Error && !("code" in e) ? e.message : apiErrorToFa(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mb-3">
      <Label label={label} />
      {value ? (
        <div className="space-y-2">
          {value.kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded file
            <img src={value.url} alt="" className="w-full rounded-lg border border-line object-cover" style={{ aspectRatio: `${value.width} / ${value.height}` }} />
          ) : (
            <video src={value.url} poster={value.poster ?? undefined} muted playsInline controls className="w-full rounded-lg border border-line" style={{ aspectRatio: `${value.width} / ${value.height}` }} />
          )}
          {value.kind === "video" ? (
            <label className={smallBtn}>
              <ImagePlus aria-hidden="true" className="size-4" /> {value.poster ? "تغییر تصویر پوستر" : "افزودن تصویر پوستر (الزامی)"}
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={(e) => pick(e.target.files?.[0], "poster")} />
            </label>
          ) : null}
          <button type="button" className={smallBtn} onClick={() => onChange(null)}>
            <Trash2 aria-hidden="true" className="size-4" /> حذف
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <label className={smallBtn}>
            <ImagePlus aria-hidden="true" className="size-4" /> {busy ? "در حال بارگذاری…" : "بارگذاری تصویر"}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" disabled={busy} onChange={(e) => pick(e.target.files?.[0], "image")} />
          </label>
          {allowVideo ? (
            <label className={smallBtn}>
              <Upload aria-hidden="true" className="size-4" /> بارگذاری ویدیو
              <input type="file" accept="video/mp4,video/webm" className="sr-only" disabled={busy} onChange={(e) => pick(e.target.files?.[0], "video")} />
            </label>
          ) : null}
        </div>
      )}
      <p className="mt-1 text-xs leading-6 text-muted-foreground">تصویر: JPG، PNG، WebP یا AVIF تا ۸ مگابایت{allowVideo ? " · ویدیو: MP4 یا WebM تا ۲۰ مگابایت" : ""}</p>
      {error ? <p role="alert" className="text-sm leading-6 text-destructive">{error}</p> : null}
    </div>
  );
}

export const mediaField = (label: string, allowVideo = true): CustomField<Media | null> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <MediaInput label={label} value={value} onChange={onChange} allowVideo={allowVideo} />,
});

/* ------------------------------------------------- Jalali date and time */

const TEHRAN_OFFSET_MIN = 210; // UTC+03:30, no DST since 2022
const faDateTime = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" });

/** Tehran wall-clock parts of an instant. */
function tehranParts(iso: string) {
  const d = new Date(Date.parse(iso) + TEHRAN_OFFSET_MIN * 60_000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(), time: `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}` };
}
/** A calendar day picked in the browser plus a Tehran "HH:MM" → UTC ISO. */
function toUtcIso(day: Date, time: string) {
  const [hh, mm] = time.split(":").map(Number);
  return new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), hh || 0, mm || 0) - TEHRAN_OFFSET_MIN * 60_000).toISOString();
}

export function formatTehran(iso: string | null | undefined) {
  return iso ? faDateTime.format(new Date(iso)) : "";
}

function DateTimeInput({ label, value, onChange }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const parts = value ? tehranParts(value) : null;
  const day = parts ? new Date(parts.y, parts.m, parts.day) : undefined;
  const [time, setTime] = useState(parts?.time ?? "12:00");
  useEffect(() => {
    if (value) setTime(tehranParts(value).time);
  }, [value]);
  return (
    <div className="mb-3">
      <Label label={label} />
      <div className="flex items-center gap-2">
        <button type="button" className={`${control} text-start`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {value ? formatTehran(value) : "بدون زمان‌بندی"}
        </button>
        {value ? (
          <button type="button" className={smallBtn} onClick={() => onChange(null)} aria-label={`پاک کردن ${label}`}>
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-2 rounded-lg border border-line p-2">
          <DayPicker mode="single" dir="rtl" selected={day} onSelect={(d) => d && onChange(toUtcIso(d, time))} />
          <label className="mt-2 flex items-center gap-2 text-sm leading-6">
            ساعت (به وقت تهران)
            <input
              type="time"
              dir="ltr"
              className={control}
              value={time}
              onChange={(e) => {
                setTime(e.target.value);
                if (day) onChange(toUtcIso(day, e.target.value));
              }}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

export const dateTimeField = (label: string): CustomField<string | null> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <DateTimeInput label={label} value={value} onChange={onChange} />,
});

/* ---------------------------------------------------------------- badges */

let badgeCache: Promise<BadgeView[]> | null = null;
export const loadBadges = (fresh = false) => {
  if (fresh || !badgeCache) badgeCache = apiGet<BadgeView[]>("/api/admin/badges").catch(() => []);
  return badgeCache;
};

function BadgesInput({ label, value, onChange, max }: { label: string; value: number[] | null | undefined; onChange: (v: number[]) => void; max: number }) {
  const [badges, setBadges] = useState<BadgeView[]>([]);
  useEffect(() => {
    void loadBadges().then(setBadges);
  }, []);
  const ids = value ?? [];
  const toggle = (id: number) => onChange(ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < max ? [...ids, id] : ids);
  return (
    <fieldset className="mb-3">
      <legend className="mb-1 text-xs font-bold leading-6 text-muted-foreground">
        {label} (حداکثر {max.toLocaleString("fa-IR")})
      </legend>
      {badges.length === 0 ? (
        <p className="text-sm leading-6 text-muted-foreground">هنوز برچسبی ساخته نشده است. از صفحهٔ «برچسب‌ها» بسازید.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {badges.map((b) => (
            <label key={b.id} className="flex min-h-11 items-center gap-2 text-sm leading-6">
              <input type="checkbox" className="size-5" checked={ids.includes(b.id)} disabled={!ids.includes(b.id) && ids.length >= max} onChange={() => toggle(b.id)} />
              <span className="rounded-full px-2 text-xs font-bold leading-6" style={{ background: b.bgColor, color: b.textColor }}>
                {b.text}
              </span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

export const badgesField = (label = "برچسب‌ها", max = 3): CustomField<number[]> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <BadgesInput label={label} value={value} onChange={onChange} max={max} />,
});
