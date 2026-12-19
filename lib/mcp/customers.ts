import { z } from "zod";
import { Prisma } from "@prisma/client";
import { normalizeIranianMobile } from "@/lib/phone";
import { toLatinDigits } from "@/lib/validators";
import { mcpError } from "./schemas";

const querySchema = z.object({
  id: z.number().int().positive().max(2147483647).optional(),
  query: z.string().trim().min(1).max(100).optional(),
  page: z.number().int().min(1).max(1000000).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
}).strict();
const select = {
  id: true, firstName: true, lastName: true, phoneNumber: true, email: true, role: true,
  city: true, shopName: true, isActive: true, createdAt: true, updatedAt: true,
} as const;

export function customerFilter(input: unknown) {
  const parsed = querySchema.safeParse(input);
  if (!parsed.success) throw mcpError(400, "VALIDATION_FAILED");
  const { id, query, page, pageSize } = parsed.data;
  const where: Prisma.UserWhereInput = { role: { in: ["RETAIL", "WHOLESALE"] }, ...(id ? { id } : {}) };
  if (query) {
    const latin = toLatinDigits(query);
    if (query.includes("@")) {
      if (!z.string().email().safeParse(query).success) throw mcpError(400, "VALIDATION_FAILED");
      where.email = { equals: query.toLowerCase(), mode: "insensitive" };
    } else if (/^[+\d\s()-]+$/.test(latin)) {
      const phone = normalizeIranianMobile(latin);
      if (!/^\+989\d{9}$/.test(phone)) throw mcpError(400, "VALIDATION_FAILED");
      where.phoneNumber = phone;
    } else {
      where.OR = [{ firstName: { contains: query, mode: "insensitive" } }, { lastName: { contains: query, mode: "insensitive" } }];
    }
  }
  return { where, page, pageSize };
}

export async function listCustomers(tx: Prisma.TransactionClient, input: unknown) {
  const { where, page, pageSize } = customerFilter(input);
  const total = await tx.user.count({ where });
  const items = await tx.user.findMany({ where, select, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize });
  return { items, total, page, pageSize, hasNextPage: page * pageSize < total };
}

export async function getCustomer(tx: Prisma.TransactionClient, id: number) {
  const customer = await tx.user.findFirst({ where: { id, role: { in: ["RETAIL", "WHOLESALE"] } }, select });
  if (!customer) throw mcpError(404, "NOT_FOUND");
  return customer;
}

export async function setCustomerActive(tx: Prisma.TransactionClient, id: number, isActive: boolean) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR UPDATE`;
  const customer = await getCustomer(tx, id);
  const result = customer.isActive === isActive ? customer : await tx.user.update({ where: { id }, data: { isActive }, select: { id: true, isActive: true, updatedAt: true } });
  return { id: result.id, isActive: result.isActive, updatedAt: result.updatedAt };
}
