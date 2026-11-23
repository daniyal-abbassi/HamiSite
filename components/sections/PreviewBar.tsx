"use client";

import { useState } from "react";
import { Eye } from "lucide-react";

/** Shown only to an admin viewing the unpublished draft (spec 049 FR-042). */
export function PreviewBar() {
  const [busy, setBusy] = useState(false);
  const exit = async () => {
    setBusy(true);
    await fetch("/api/admin/preview", { method: "DELETE" }).catch(() => undefined);
    window.location.reload();
  };
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-[60] flex items-center justify-center gap-3 bg-foreground px-4 py-2 text-background"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <Eye aria-hidden="true" className="size-4" />
      <span className="text-sm leading-6">پیش‌نمایش — منتشر نشده</span>
      <button
        type="button"
        onClick={exit}
        disabled={busy}
        className="min-h-11 rounded-full border border-current px-4 text-sm leading-6"
      >
        خروج از پیش‌نمایش
      </button>
    </div>
  );
}
