import type { PrismaClient, Prisma } from "@prisma/client";
export function reconcileUpload(prisma: PrismaClient, options: {
  siteId: string; grantId: string; operationId: string; mediaDir: string;
  correlationId?: string; recovery?: boolean;
}): Promise<{ state: string; result: Prisma.JsonValue }>;
