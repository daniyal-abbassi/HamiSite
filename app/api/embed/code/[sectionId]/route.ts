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

// Reports the content height to the parent; the parent accepts it only from this frame's window.
// Measures <body>, not <html>: the root's scrollHeight never drops below the frame's own height,
// so a frame that starts at the placeholder height could only grow, never shrink to fit.
const HEIGHT_REPORTER =
  "<script>(function(){function s(){parent.postMessage({type:'hami-embed-height',h:Math.ceil(document.body.getBoundingClientRect().height)},'*')}" +
  "if(window.ResizeObserver){new ResizeObserver(s).observe(document.body)}window.addEventListener('load',s);" +
  // The shop may still be hydrating when the frame first reports; it asks again once it listens.
  "window.addEventListener('message',function(e){if(e.source===parent&&e.data&&e.data.type==='hami-embed-measure')s()});s()})();</script>";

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

  const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}body{display:flow-root}</style></head><body>${section.props.html}${HEIGHT_REPORTER}</body></html>`;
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
