import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { assertLayoutKey, getDraftState, getPublishedLayout } from "@/lib/site-layout/store";
import { isLive } from "@/lib/site-layout/visibility";
import { ApiError } from "@/lib/http";

/**
 * The owner's code-section document (spec 049 FR-030/031, research R7). Served under /api/,
 * outside the middleware matcher, so the shop's nonce CSP is untouched. The header-level
 * `sandbox` gives this document an opaque origin even when opened directly: no shop cookies,
 * storage, parent DOM or top navigation. Never add allow-same-origin or allow-top-navigation.
 */
const SANDBOX_CSP =
  "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms; " +
  "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'";

// Reports the document height to the parent; the parent accepts it only from this frame's window.
const HEIGHT_REPORTER =
  "<script>(function(){function s(){parent.postMessage({type:'hami-embed-height',h:document.documentElement.scrollHeight},'*')}" +
  "if(window.ResizeObserver){new ResizeObserver(s).observe(document.documentElement)}window.addEventListener('load',s);s()})();</script>";

const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request, { params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const url = new URL(request.url);
  const key = url.searchParams.get("key") ?? "home";
  try {
    assertLayoutKey(key);
  } catch (error) {
    if (error instanceof ApiError) return notFound();
    throw error;
  }

  const draft = url.searchParams.get("draft") === "1";
  if (draft) {
    const user = await getSessionUser(request).catch(() => null);
    if (!user || !user.isActive || user.role !== Role.ADMIN) return notFound();
  }

  const layout = draft ? (await getDraftState(key).catch(() => null))?.data : await getPublishedLayout(key);
  const section = layout?.content.find((s) => s.props.id === sectionId);
  if (!section || section.type !== "Code" || !isLive(section.props, new Date())) return notFound();

  const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}</style></head><body>${section.props.html}${HEIGHT_REPORTER}</body></html>`;
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": SANDBOX_CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": draft ? "no-store" : "public, max-age=0, must-revalidate",
    },
  });
}
