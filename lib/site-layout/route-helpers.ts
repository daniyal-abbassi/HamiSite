import { Role } from "@prisma/client";
import type { NextResponse } from "next/server";
import type { User } from "@prisma/client";
import type { z } from "zod";
import { withAuth } from "@/lib/auth";
import { ApiError } from "@/lib/http";
import { assertLayoutKey, type LayoutKey } from "./store";

/** Admin-only layout route (spec 049 FR-044): role gate, same-origin check and error envelope come from withAuth. */
export function layoutRoute<P extends { key: string }>(
  handler: (request: Request, ctx: { user: User; params: P; key: LayoutKey }) => Promise<NextResponse>,
) {
  return withAuth<P>(
    async (request, { user, params }) => {
      assertLayoutKey(params.key);
      return handler(request, { user, params, key: params.key });
    },
    { roles: [Role.ADMIN] },
  );
}

export async function parseBody<T extends z.ZodTypeAny>(request: Request, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    throw new ApiError(400, "درخواست نامعتبر است.", { issues });
  }
  return parsed.data;
}

export function positiveId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(404, "پیدا نشد.");
  return id;
}
