import { Role } from "@prisma/client";
import { withAuth } from "@/lib/auth";
import { ApiError, ok } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { revalidateHomepage } from "@/lib/revalidate-homepage";
import { assertBadgeRules, badgeInput, serializeBadge } from "@/lib/site-layout/badges";
import { badgeSectionUsage, stripFromLayout } from "@/lib/site-layout/font-usage";
import { parseBody, positiveId } from "@/lib/site-layout/route-helpers";
import { rewriteDrafts } from "@/lib/site-layout/store";

export const PATCH = withAuth<{ id: string }>(
  async (request, { params }) => {
    const id = positiveId(params.id);
    const current = await prisma.badge.findUnique({ where: { id } });
    if (!current) throw new ApiError(404, "برچسب پیدا نشد.");
    const patch = await parseBody(request, badgeInput.partial());
    const merged = { ...serializeBadge(current), ...patch };
    assertBadgeRules(merged);
    const badge = await prisma.badge.update({
      where: { id },
      data: {
        ...patch,
        ...("startsAt" in patch ? { startsAt: patch.startsAt ? new Date(patch.startsAt) : null } : {}),
        ...("endsAt" in patch ? { endsAt: patch.endsAt ? new Date(patch.endsAt) : null } : {}),
      },
    });
    revalidateHomepage();
    return ok(serializeBadge(badge));
  },
  { roles: [Role.ADMIN] },
);

/** Deleting a badge in use needs ?confirm=1; it is then removed from products and drafts (FR-039). */
export const DELETE = withAuth<{ id: string }>(
  async (request, { user, params }) => {
    const id = positiveId(params.id);
    const badge = await prisma.badge.findUnique({ where: { id }, include: { _count: { select: { products: true } } } });
    if (!badge) throw new ApiError(404, "برچسب پیدا نشد.");
    const usage = { products: badge._count.products, sections: await badgeSectionUsage(id) };
    if ((usage.products || usage.sections) && new URL(request.url).searchParams.get("confirm") !== "1") {
      throw ApiError.coded(409, "CONFLICT", "این برچسب در حال استفاده است.", { usage });
    }
    await prisma.$transaction(async (tx) => {
      await rewriteDrafts(tx, (data) => stripFromLayout(data, { badgeId: id }), user.id);
      await tx.badge.delete({ where: { id } }); // ProductBadge rows cascade
    });
    revalidateHomepage();
    return ok({ deleted: id });
  },
  { roles: [Role.ADMIN] },
);
