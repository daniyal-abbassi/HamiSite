import { Role } from "@prisma/client";
import { withAuth } from "@/lib/auth";
import { ApiError, ok } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { revalidateHomepage } from "@/lib/revalidate-homepage";
import { fontUsage, stripFromLayout } from "@/lib/site-layout/font-usage";
import { positiveId } from "@/lib/site-layout/route-helpers";
import { rewriteDrafts } from "@/lib/site-layout/store";

/**
 * Delete an uploaded font (spec 049 FR-069). Without ?confirm=1 it answers 409 with where the
 * font is used. With it, drafts and badges fall back to the site font. The file stays on disk
 * so any restorable version that still names it keeps rendering.
 */
export const DELETE = withAuth<{ id: string }>(
  async (request, { user, params }) => {
    const id = positiveId(params.id);
    const font = await prisma.siteFont.findUnique({ where: { id } });
    if (!font) throw new ApiError(404, "فونت پیدا نشد.");
    const ref = `upload:${id}`;
    const usage = await fontUsage(ref);
    const used = usage.sections.length + usage.badges.length + usage.versions;
    if (used && new URL(request.url).searchParams.get("confirm") !== "1") {
      throw ApiError.coded(409, "CONFLICT", "این فونت در حال استفاده است.", { usage });
    }
    await prisma.$transaction(async (tx) => {
      await rewriteDrafts(tx, (data) => stripFromLayout(data, { fontRef: ref }), user.id);
      await tx.badge.updateMany({ where: { font: ref }, data: { font: null } });
      await tx.siteFont.delete({ where: { id } });
    });
    // shortcut: font files are never removed (a restorable version may name them); add a sweep if disk use matters.
    revalidateHomepage();
    return ok({ deleted: id });
  },
  { roles: [Role.ADMIN] },
);
