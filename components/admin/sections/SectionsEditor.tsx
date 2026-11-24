"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionBar, Puck, createUsePuck, setDeep, type Data, type PuckAction } from "@puckeditor/core";
import "@puckeditor/core/no-external.css"; // never fetch Puck's CDN font (CSP + no outside dependencies)
import "./sections-editor.css";
import { ArrowDown, ArrowUp, Eye, RotateCcw, Save, Send, Trash2, TriangleAlert } from "lucide-react";
import { apiGet, apiMutate, ApiClientError } from "@/lib/api-client";
import { apiErrorToFa } from "@/lib/api-error-fa";
import { canInsert, editorConfig, type EditorMetadata } from "@/lib/site-layout/puck-config.editor";
import { normalizeLayout, toEditorData } from "@/lib/site-layout/normalize";
import { layoutSchema } from "@/lib/site-layout/schema";
import { validateLayout, type Issue } from "@/lib/site-layout/validate";
import type { BadgeView } from "@/lib/site-layout/render-context";
import { faDictionary } from "./fa-dictionary";
import { loadBadges } from "./fields";
import { DeletedPanel } from "./DeletedPanel";
import { VersionsPanel } from "./VersionsPanel";

type LayoutResponse = {
  draft: Data;
  draftRev: number;
  publishedIds: string[] | null;
  hasUnpublishedChanges: boolean;
  updatedAt: string | null;
};

const usePuckStore = createUsePuck();
const DRAFT_STASH = "hami.sections.unsaved";
const btn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line px-3 text-sm font-bold leading-6 hover:bg-foreground/5 disabled:cursor-not-allowed disabled:opacity-50";

type Notice = { tone: "error" | "ok" | "warn"; text: string } | null;

/** Validate exactly what will be sent: normalized, schema-parsed, then the document rules. */
function check(data: Data, mode: "save" | "publish"): { issues: Issue[]; warnings: Issue[] } {
  const parsed = layoutSchema.safeParse(normalizeLayout(data));
  if (!parsed.success) return { issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })), warnings: [] };
  return validateLayout(parsed.data, mode);
}

/** Human location for an issue path such as "content.3.props.items.0.style.text". */
function whereIs(path: string, data: Data) {
  const m = /^content\.(\d+)(?:\.props\.items\.(\d+))?/.exec(path);
  if (!m) return "صفحه";
  const section = data.content[Number(m[1])];
  const label = (section?.props as { label?: string })?.label || section?.type || "بخش";
  return m[2] !== undefined ? `${label} ← بنر ${(Number(m[2]) + 1).toLocaleString("fa-IR")}` : label;
}

export function SectionsEditor() {
  const [state, setState] = useState<LayoutResponse | null>(null);
  const [data, setData] = useState<Data | null>(null); // live copy, for validation and saving
  const [initialData, setInitialData] = useState<Data | null>(null); // what Puck starts from; changes only on (re)load
  const [rev, setRev] = useState(0);
  const [stale, setStale] = useState<{ updatedAt: string | null } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [serverIssues, setServerIssues] = useState<Issue[]>([]);
  const [badges, setBadges] = useState<Record<number, BadgeView>>({});
  const [editorKey, setEditorKey] = useState(0);
  const dispatchRef = useRef<((a: PuckAction) => void) | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    return patchPuckA11y(shell);
  }, [editorKey]);

  const load = useCallback(async () => {
    const res = await apiGet<LayoutResponse>("/api/admin/layouts/home");
    setState(res);
    let next = toEditorData(res.draft) as Data;
    try {
      const stash = sessionStorage.getItem(DRAFT_STASH);
      if (stash) {
        const saved = JSON.parse(stash) as { rev: number; data: Data };
        if (saved.rev === res.draftRev) next = saved.data; // unsaved edits from before a sign-in, same base
        sessionStorage.removeItem(DRAFT_STASH);
      }
    } catch {
      // storage unavailable: nothing was stashed
    }
    setData(next);
    setInitialData(next);
    setRev(res.draftRev);
    setStale(null);
    setDirty(false);
    setServerIssues([]);
    setEditorKey((k) => k + 1);
  }, []);

  useEffect(() => {
    load().catch((e) => setNotice({ tone: "error", text: apiErrorToFa(e, "بارگذاری صفحه ممکن نشد.") }));
    void loadBadges().then((list) => setBadges(Object.fromEntries(list.map((b) => [b.id, b]))));
  }, [load]);

  const metadata: EditorMetadata = useMemo(
    () => ({ publishedIds: state?.publishedIds ?? null, badges }),
    [state?.publishedIds, badges],
  );

  const live = useMemo(() => (data ? check(data, "save") : { issues: [], warnings: [] }), [data]);

  // The add-section catalogue lists only what can still be inserted; an emptied category is hidden.
  // (Hiding entries from inside Puck's drawer item left nameless, empty buttons behind.)
  const presentKey = data ? [...new Set(data.content.map((c) => c.type))].sort().join(",") : "";
  const config = useMemo(() => {
    const present = new Set(presentKey.split(","));
    const categories = Object.fromEntries(
      Object.entries(editorConfig.categories ?? {}).map(([key, category]) => {
        const components = (category.components ?? []).map(String).filter((name) => canInsert(name, present));
        return [key, { ...category, components, visible: category.visible !== false && components.length > 0 }];
      }),
    );
    return { ...editorConfig, categories };
  }, [presentKey]);
  const issues = serverIssues.length ? serverIssues : live.issues;

  const handleError = (e: unknown) => {
    if (e instanceof ApiClientError && e.status === 409) {
      const d = e.details as { updatedAt?: string | null } | undefined;
      setStale({ updatedAt: d?.updatedAt ?? null });
      return;
    }
    if (e instanceof ApiClientError && e.status === 401) {
      try {
        sessionStorage.setItem(DRAFT_STASH, JSON.stringify({ rev, data }));
      } catch {
        // storage blocked: the notice below still says the edit was not saved
      }
      setNotice({ tone: "error", text: "نشست شما به پایان رسیده است. تغییرات ذخیره‌نشده نگه داشته شد؛ دوباره وارد شوید و این صفحه را باز کنید." });
      return;
    }
    if (e instanceof ApiClientError && e.details && typeof e.details === "object" && "issues" in e.details) {
      setServerIssues(((e.details as { issues: Issue[] }).issues ?? []).slice(0, 20));
    }
    setNotice({ tone: "error", text: apiErrorToFa(e) });
  };

  const save = async (): Promise<number | null> => {
    if (!data) return null;
    if (live.issues.length) {
      setNotice({ tone: "error", text: "پیش از ذخیره، موارد فهرست «باید اصلاح شود» را برطرف کنید." });
      return null;
    }
    setBusy(true);
    setNotice(null);
    setServerIssues([]);
    try {
      const res = await apiMutate<{ draftRev: number }>("PUT", "/api/admin/layouts/home/draft", { expectedRev: rev, data: normalizeLayout(data) });
      setRev(res.draftRev);
      setDirty(false);
      setState((s) => (s ? { ...s, hasUnpublishedChanges: true } : s));
      setNotice({ tone: "ok", text: "پیش‌نویس ذخیره شد. برای دیدن آن در سایت، «انتشار» را بزنید." });
      return res.draftRev;
    } catch (e) {
      handleError(e);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const publish = async (confirmEmpty = false) => {
    const pubCheck = data ? check(data, "publish") : null;
    if (pubCheck?.issues.length) {
      setServerIssues(pubCheck.issues);
      setNotice({ tone: "error", text: pubCheck.issues[0].message });
      return;
    }
    const savedRev = dirty ? await save() : rev;
    if (savedRev === null) return;
    setBusy(true);
    try {
      const res = await apiMutate<{ summary: string }>("POST", "/api/admin/layouts/home/publish", { expectedRev: savedRev, ...(confirmEmpty ? { confirmEmpty: true } : {}) });
      setNotice({ tone: "ok", text: `منتشر شد: ${res.summary}. صفحهٔ اصلی تا یک دقیقه به‌روز می‌شود.` });
      await load();
    } catch (e) {
      if (e instanceof ApiClientError && (e.details as { needsConfirm?: string } | undefined)?.needsConfirm === "empty") {
        if (window.confirm("هیچ بخشی در صفحه نمایش داده نمی‌شود. با این حال منتشر شود؟")) {
          setBusy(false);
          return publish(true);
        }
        return;
      }
      handleError(e);
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (!window.confirm("همهٔ تغییرات منتشرنشده کنار گذاشته شود و پیش‌نویس به نسخهٔ منتشرشده برگردد؟")) return;
    setBusy(true);
    try {
      await apiMutate("POST", "/api/admin/layouts/home/discard", { expectedRev: rev });
      await load();
      setNotice({ tone: "ok", text: "تغییرات کنار گذاشته شد." });
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  };

  /** Apply a contrast suggestion straight into the draft. */
  const applySuggestion = (issue: Issue) => {
    if (!data || !issue.suggestion) return;
    const path = issue.path.replace(/^content\.(\d+)\.props/, "content.$1.props");
    const next = setDeep(data, path, issue.suggestion) as Data;
    dispatchRef.current?.({ type: "setData", data: next });
    setData(next);
    setServerIssues([]);
    setDirty(true);
  };

  if (!data || !state) {
    return (
      <div className="space-y-3" aria-busy="true">
        {notice ? <p role="alert" className="text-sm leading-6 text-destructive">{notice.text}</p> : <div className="h-[70dvh] animate-pulse rounded-2xl bg-foreground/5" />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {stale ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm leading-7">
          <TriangleAlert aria-hidden="true" className="size-5" />
          <span className="flex-1">
            پیش‌نویس را مدیر دیگری {stale.updatedAt ? `در ${new Date(stale.updatedAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })}` : "در همین فاصله"} تغییر داده است. ذخیرهٔ این صفحه تا بارگذاری نسخهٔ تازه متوقف است.
          </span>
          <button type="button" className={btn} onClick={() => load()}>
            بارگذاری نسخهٔ جدید
          </button>
          <button type="button" className={btn} onClick={() => setStale(null)}>
            ماندن
          </button>
        </div>
      ) : null}

      {notice ? (
        <p role={notice.tone === "error" ? "alert" : "status"} className={`rounded-xl border p-3 text-sm leading-7 ${notice.tone === "error" ? "border-destructive/40 bg-destructive/10" : "border-line bg-foreground/5"}`}>
          {notice.text}
        </p>
      ) : null}

      {issues.length ? (
        <section aria-label="موارد نیازمند اصلاح" className="rounded-xl border border-destructive/40 p-4">
          <h2 className="mb-2 text-sm font-black leading-7">باید اصلاح شود ({issues.length.toLocaleString("fa-IR")})</h2>
          <ul className="space-y-2 text-sm leading-7">
            {issues.slice(0, 12).map((issue, i) => (
              <li key={`${issue.path}-${i}`} className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{whereIs(issue.path, data)}:</span>
                <span>{issue.message}</span>
                {issue.suggestion ? (
                  <button type="button" className={btn} onClick={() => applySuggestion(issue)}>
                    <span className="size-4 rounded border border-line" style={{ background: issue.suggestion }} aria-hidden="true" />
                    اعمال رنگ پیشنهادی
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {live.warnings.length ? (
        <ul className="rounded-xl border border-line p-3 text-sm leading-7" aria-label="هشدارها">
          {live.warnings.map((w, i) => (
            <li key={i}>
              {whereIs(w.path, data)}: {w.message}
            </li>
          ))}
        </ul>
      ) : null}

      <div ref={shellRef} dir="rtl" lang="fa" className="sections-editor overflow-hidden rounded-2xl border border-line" style={{ height: "min(85dvh, 60rem)" }}>
        <Puck
          key={editorKey}
          config={config}
          data={initialData ?? data}
          metadata={metadata}
          dictionary={faDictionary}
          headerTitle="بخش‌های صفحهٔ اصلی"
          viewports={[
            { width: 390, height: "auto", label: "موبایل", icon: "Smartphone" },
            { width: 1440, height: "auto", label: "دسکتاپ", icon: "Monitor" },
          ]}
          permissions={{ delete: false }}
          onChange={(next) => {
            setData(next);
            setDirty(true);
            setServerIssues([]);
          }}
          overrides={{
            headerActions: () => (
              <HeaderActions
                busy={busy || !!stale}
                dirty={dirty}
                unpublished={state.hasUnpublishedChanges}
                blocked={live.issues.length > 0}
                onSave={() => void save()}
                onPublish={() => void publish()}
                onDiscard={() => void discard()}
                dispatchRef={dispatchRef}
              />
            ),
            actionBar: ({ label, children, parentAction }) => (
              <ActionBar label={label}>
                <ActionBar.Group>
                  {parentAction}
                  <MoveAndDelete />
                </ActionBar.Group>
                <ActionBar.Group>{children}</ActionBar.Group>
              </ActionBar>
            ),
          }}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <VersionsPanel rev={rev} onChanged={load} />
        <DeletedPanel rev={rev} onChanged={load} />
      </div>
    </div>
  );
}

function HeaderActions({
  busy,
  dirty,
  unpublished,
  blocked,
  onSave,
  onPublish,
  onDiscard,
  dispatchRef,
}: {
  busy: boolean;
  dirty: boolean;
  unpublished: boolean;
  blocked: boolean;
  onSave: () => void;
  onPublish: () => void;
  onDiscard: () => void;
  dispatchRef: React.MutableRefObject<((a: PuckAction) => void) | null>;
}) {
  const dispatch = usePuckStore((s) => s.dispatch);
  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch, dispatchRef]);
  return (
    <div className="flex flex-wrap items-center gap-2" dir="rtl">
      {dirty || unpublished ? <span className="text-xs font-bold leading-6 text-muted-foreground">تغییرات منتشرنشده</span> : null}
      <button type="button" className={btn} onClick={onDiscard} disabled={busy}>
        <RotateCcw aria-hidden="true" className="size-4" /> لغو تغییرات
      </button>
      <a className={btn} href="/api/admin/preview" target="_blank" rel="noopener" title="ابتدا ذخیره کنید؛ پیش‌نمایش آخرین پیش‌نویس ذخیره‌شده را نشان می‌دهد.">
        <Eye aria-hidden="true" className="size-4" /> پیش‌نمایش کامل
      </a>
      <button type="button" className={btn} onClick={onSave} disabled={busy || !dirty || blocked}>
        <Save aria-hidden="true" className="size-4" /> ذخیرهٔ پیش‌نویس
      </button>
      <button type="button" className={`${btn} border-transparent bg-foreground text-background hover:bg-foreground/90`} onClick={onPublish} disabled={busy || blocked}>
        <Send aria-hidden="true" className="size-4" /> انتشار
      </button>
    </div>
  );
}

/** Keyboard/touch reordering and a confirmed delete (FR-002/003). */
function MoveAndDelete() {
  const selector = usePuckStore((s) => s.appState.ui.itemSelector);
  const content = usePuckStore((s) => s.appState.data.content);
  const dispatch = usePuckStore((s) => s.dispatch);
  if (!selector || selector.index === undefined) return null;
  const index = selector.index;
  const zone = selector.zone ?? "root:default-zone";
  const item = content[index];
  if (!item) return null;
  const label = (item.props as { label?: string }).label || item.type;
  const move = (to: number) => {
    dispatch({ type: "reorder", sourceIndex: index, destinationIndex: to, destinationZone: zone });
    // Keep the moved section selected; otherwise a second press would move its neighbour.
    dispatch({ type: "setUi", ui: { itemSelector: { index: to, zone } } });
  };
  const deletable = item.type !== "Hero"; // the hero carries the page's h1 and the announcement bar
  return (
    <>
      <ActionBar.Action label="انتقال به بالا" onClick={() => move(index - 1)} disabled={index === 0}>
        <ArrowUp aria-hidden="true" size={16} />
      </ActionBar.Action>
      <ActionBar.Action label="انتقال به پایین" onClick={() => move(index + 1)} disabled={index >= content.length - 1}>
        <ArrowDown aria-hidden="true" size={16} />
      </ActionBar.Action>
      {deletable ? (
        <ActionBar.Action
          label="حذف"
          onClick={() => {
            if (window.confirm(`بخش «${label}» حذف شود؟ تا ۳۰ روز از «حذف‌شده‌های اخیر» قابل بازگردانی است (پس از ذخیره).`)) {
              dispatch({ type: "remove", index, zone });
            }
          }}
        >
          <Trash2 aria-hidden="true" size={16} />
        </ActionBar.Action>
      ) : null}
    </>
  );
}

/**
 * Puck gaps it has no option for (spec 049 T094): its sidebar tabs are plain divs that a keyboard
 * cannot reach, and its canvas iframe has no title. Patched in place, re-applied as Puck re-renders.
 */
function patchPuckA11y(shell: HTMLElement) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).click();
  };
  const patched = new Set<HTMLElement>();
  const apply = () => {
    shell.querySelectorAll<HTMLElement>('[class*="_NavItem-link_"]').forEach((tab) => {
      if (patched.has(tab)) return;
      patched.add(tab);
      tab.setAttribute("role", "button");
      tab.tabIndex = 0;
      tab.addEventListener("keydown", onKey);
    });
    const frame = shell.querySelector("iframe");
    if (frame && !frame.title) frame.title = "پیش‌نمایش صفحه در ویرایشگر";
  };
  apply();
  const observer = new MutationObserver(apply);
  observer.observe(shell, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    patched.forEach((tab) => tab.removeEventListener("keydown", onKey));
  };
}
