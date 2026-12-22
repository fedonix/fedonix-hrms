import { NextResponse } from "next/server";
import { loginSchema } from "@/lib/validators/auth";
import { isDatabaseConfigured } from "@/lib/env";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import {
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/server/auth/session";
import { authenticateUser } from "@/server/auth/service";
import { cookies } from "next/headers";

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

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Database is not configured. Configure DATABASE_URL in .env.local and run migrations first.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Please enter both username and password." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const ctx = getRequestContextFromRequest(request);
  const cookieStore = await cookies();
  const existingSessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;

  try {
    const result = await authenticateUser({
      username: parsed.data.username,
      password: parsed.data.password,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      existingSessionToken,
    });

    if (!result.ok) {
      const status = result.code === "RATE_LIMITED" ? 429 : 401;
      return NextResponse.json(
        { ok: false, error: result.message },
        { status, headers: NO_STORE_HEADERS },
      );
    }

    const response = NextResponse.json(
      {
        ok: true,
        user: {
          publicId: result.user.publicId,
          username: result.user.username,
          displayName: result.user.displayName,
          role: result.user.role,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );

    response.cookies.set(
      SESSION_COOKIE_NAME,
      result.rawSessionToken,
      getSessionCookieOptions(result.expiresAt),
    );

    return response;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Unable to process sign-in right now." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
