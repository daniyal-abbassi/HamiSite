import { Role } from "@prisma/client";
import { withAuth } from "@/lib/auth";
import { ApiError, ok } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { revalidateHomepage } from "@/lib/revalidate-homepage";
import { assertBadgeRules, badgeInput, serializeBadge } from "@/lib/site-layout/badges";
import { badgeSectionUsage } from "@/lib/site-layout/font-usage";
import { parseBody } from "@/lib/site-layout/route-helpers";

export const GET = withAuth(
  async () => {
    const badges = await prisma.badge.findMany({ orderBy: { createdAt: "desc" }, include: { _count: { select: { products: true } } } });
    const out = [];
    for (const b of badges) out.push({ ...serializeBadge(b), usage: { products: b._count.products, sections: await badgeSectionUsage(b.id) } });
    return ok(out);
  },
  { roles: [Role.ADMIN] },
);

export const POST = withAuth(
  async (request) => {
    const input = await parseBody(request, badgeInput);
    assertBadgeRules(input);
    if (input.font?.startsWith("upload:") && !(await prisma.siteFont.findUnique({ where: { id: Number(input.font.slice(7)) } }))) {
      throw new ApiError(400, "فونت انتخاب‌شده وجود ندارد.");
    }
    const badge = await prisma.badge.create({
      data: { ...input, font: input.font ?? null, startsAt: input.startsAt ? new Date(input.startsAt) : null, endsAt: input.endsAt ? new Date(input.endsAt) : null },
    });
    revalidateHomepage();
    return ok(serializeBadge(badge));
  },
  { roles: [Role.ADMIN] },
);
