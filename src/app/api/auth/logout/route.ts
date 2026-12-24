import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/env";
import { AUDIT_ACTIONS, writeSimplifiedAuditLog } from "@/server/audit";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import {
  getSessionCookieOptions,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
  validateSessionToken,
} from "@/server/auth/session";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

export async function POST(request: Request) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawToken && isDatabaseConfigured()) {
    try {
      const ctx = getRequestContextFromRequest(request);
      const user = await validateSessionToken(rawToken);
      await revokeSessionByToken(rawToken);

      if (user) {
        await writeSimplifiedAuditLog({
          actorUserId: user.id,
          actorUsername: user.username,
          actorRole: user.role,
          action: AUDIT_ACTIONS.AUTH_LOGOUT,
          entityType: "SESSION",
          entityId: user.sessionPublicId,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        });
      }
    } catch {
      // Clear cookie even if DB revocation encounters transient error
    }
  }

  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: NO_STORE_HEADERS },
  );
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...getSessionCookieOptions(new Date(0)),
    maxAge: 0,
  });

  return response;
}
