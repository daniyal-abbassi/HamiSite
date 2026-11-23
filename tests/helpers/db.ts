import { prisma } from "@/lib/prisma";

export async function resetDb() {
  await prisma.$transaction([
    // spec 049 — section manager tables (product_badges before products and badges)
    prisma.productBadge.deleteMany(),
    prisma.badge.deleteMany(),
    prisma.siteFont.deleteMany(),
    prisma.deletedSection.deleteMany(),
    prisma.siteLayoutVersion.deleteMany(),
    prisma.siteLayout.deleteMany(),
    prisma.registrationProof.deleteMany(),
    prisma.otpRequestBucket.deleteMany(),
    prisma.siteSetting.deleteMany(),
    prisma.couponUsage.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.orderItem.deleteMany(),
    prisma.order.deleteMany(),
    prisma.cartItem.deleteMany(),
    prisma.cart.deleteMany(),
    prisma.productHistory.deleteMany(),
    prisma.priceTier.deleteMany(),
    prisma.productVariant.deleteMany(),
    prisma.productTag.deleteMany(),
    prisma.productImage.deleteMany(),
    prisma.product.deleteMany(),
    prisma.coupon.deleteMany(),
    prisma.category.deleteMany(),
    prisma.brand.deleteMany(),
    prisma.address.deleteMany(),
    prisma.session.deleteMany(),
    prisma.otpCode.deleteMany(),
    prisma.partnerApplication.deleteMany(),
    prisma.user.deleteMany(),
  ]);
}
