import { cookies } from "next/headers";
import { Role } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";

/**
 * True when the current Server Component request belongs to an active admin. Reads cookies,
 * which makes the render dynamic — call it only inside the Draft Mode branch so the public
 * homepage stays statically cached.
 */
export async function isAdminRequest(): Promise<boolean> {
  try {
    const cookie = (await cookies()).toString();
    if (!cookie) return false;
    const user = await getSessionUser(new Request("http://internal/", { headers: { cookie } }));
    return !!user && user.isActive && user.role === Role.ADMIN;
  } catch {
    return false;
  }
}
