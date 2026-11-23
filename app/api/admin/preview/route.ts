import { Role } from "@prisma/client";
import { draftMode } from "next/headers";
import { NextResponse } from "next/server";
import { withAuth } from "@/lib/auth";

/**
 * Full-page draft preview (spec 049 FR-042, research R6). Draft Mode alone is not trusted:
 * the homepage also re-checks for an admin session before it reads the draft.
 */
export const GET = withAuth(
  async () => {
    (await draftMode()).enable();
    // Relative Location: request.url can carry an internal host (dev, reverse proxy), and the
    // session and draft cookies only exist on the host the admin is actually using.
    return new NextResponse(null, { status: 307, headers: { Location: "/" } });
  },
  { roles: [Role.ADMIN] },
);

export async function DELETE() {
  (await draftMode()).disable();
  return new NextResponse(null, { status: 204 });
}
