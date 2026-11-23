import { Role } from "@prisma/client";
import { z } from "zod";
import { withAuth } from "@/lib/auth";
import { ApiError, ok } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { revalidateHomepage } from "@/lib/revalidate-homepage";
import { parseBody, positiveId } from "@/lib/site-layout/route-helpers";

const body = z.object({ badgeIds: z.array(z.number().int().positive()).max(5) }).strict();

/** Replace a product's ordered badge set (spec 049 FR-039). */
export const PUT = withAuth<{ id: string }>(
  async (request, { params }) => {
    const productId = positiveId(params.id);
    const { badgeIds } = await parseBody(request, body);
    const unique = [...new Set(badgeIds)];
    if (!(await prisma.product.findUnique({ where: { id: productId }, select: { id: true } }))) throw new ApiError(404, "محصول پیدا نشد.");
    const found = await prisma.badge.count({ where: { id: { in: unique } } });
    if (found !== unique.length) throw new ApiError(404, "برچسب پیدا نشد.");
    await prisma.$transaction([
      prisma.productBadge.deleteMany({ where: { productId } }),
      prisma.productBadge.createMany({ data: unique.map((badgeId, order) => ({ productId, badgeId, order })) }),
    ]);
    revalidateHomepage();
    return ok({ productId, badgeIds: unique });
  },
  { roles: [Role.ADMIN] },
);
