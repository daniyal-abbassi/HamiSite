import { draftMode } from "next/headers";
import { prisma } from "@/lib/prisma";
import { fontFaceCss } from "./fonts";
import { isAdminRequest } from "./admin-session";
import { getDraftState, getPublishedLayout, type LayoutKey } from "./store";
import type { Layout } from "./schema";
import { filterVisible, isLive } from "./visibility";
import { fontsUsed } from "./validate";
import type { BadgeView, RenderContext } from "./render-context";
import { log } from "@/lib/logger";

/**
 * Everything a managed page needs to render (spec 049): the visible layout, the badges it
 * references, the @font-face CSS for exactly the fonts it uses, and whether this is an admin's
 * draft preview. Every DB read degrades to "nothing extra" so the page itself never fails.
 */
export async function loadPageRender(key: LayoutKey) {
  const now = new Date();
  let draft = false;
  let layout: Layout;
  if ((await draftMode()).isEnabled && (await isAdminRequest())) {
    draft = true;
    layout = await getDraftState(key).then((s) => s.data).catch(() => getPublishedLayout(key));
  } else {
    layout = await getPublishedLayout(key);
  }
  const visible = filterVisible(layout, now);

  const badgeIds = new Set<number>();
  for (const s of visible.content) {
    s.props.badgeIds.forEach((id) => badgeIds.add(id));
    if (s.type === "Banners") s.props.items.forEach((b) => b.badgeIds.forEach((id) => badgeIds.add(id)));
  }

  const badges: Record<number, BadgeView> = {};
  const badgeFonts = new Map<number, string | null>();
  if (badgeIds.size) {
    try {
      const rows = await prisma.badge.findMany({ where: { id: { in: [...badgeIds] } } });
      for (const b of rows) {
        if (!isLive({ startsAt: b.startsAt?.toISOString(), endsAt: b.endsAt?.toISOString() }, now)) continue;
        badges[b.id] = { id: b.id, text: b.text, textColor: b.textColor, bgColor: b.bgColor, font: b.font };
        badgeFonts.set(b.id, b.font);
      }
    } catch (error) {
      log("warn", "site_layout.badges_unavailable", { error });
    }
  }

  const refs = fontsUsed(visible, badgeFonts);
  let fontCss = "";
  if (refs.size) {
    const uploadIds = [...refs].map((r) => /^upload:(\d+)$/.exec(r)?.[1]).filter(Boolean).map(Number);
    let uploads: Awaited<ReturnType<typeof prisma.siteFont.findMany>> = [];
    if (uploadIds.length) {
      try {
        uploads = await prisma.siteFont.findMany({ where: { id: { in: uploadIds } } });
      } catch (error) {
        log("warn", "site_layout.fonts_unavailable", { error });
      }
    }
    fontCss = fontFaceCss(refs, uploads);
  }

  const ctx: RenderContext = { draft, badges };
  return { data: visible, ctx, fontCss, draft };
}
