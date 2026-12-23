import { NextResponse } from "next/server";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import type { AuthenticatedUser } from "@/server/auth/session";
import {
  accessCredentialFieldSecretService,
  type SecretAccessResult,
} from "@/server/services/credentials";

export const SECRET_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
  "X-Content-Type-Options": "nosniff",
  Vary: "Cookie, Origin",
} as const;

export interface SecretRouteDeps {
  verifyOrigin?: (req: Request) => boolean;
  requireUser?: () => Promise<AuthenticatedUser>;
  accessSecret?: typeof accessCredentialFieldSecretService;
}

/**
 * Shared Node.js POST handler for explicit Reveal and Copy requests.
 * Order of checks:
 * 1. CSRF same-origin verification (403 on mismatch)
 * 2. Strict JSON Content-Type check (415)
 * 3. Server-side authentication & active user verification BEFORE any DB lookup
 *    (never leaks whether a credential exists to unauthorized callers)
 * 4. Fail-closed rate limit, single-field decryption, and mandatory audit log
 * 5. Strictly uncached response headers (Cache-Control: no-store)
 */
export async function handleCredentialSecretPost(
  request: Request,
  params: { publicId: string; fieldPublicId: string },
  mode: "REVEAL" | "COPY",
  deps?: SecretRouteDeps,
): Promise<NextResponse> {
  const verifyOriginFn = deps?.verifyOrigin ?? verifyCsrfOrigin;
  if (!verifyOriginFn(request)) {
    return NextResponse.json(
      { ok: false, code: "CSRF_FORBIDDEN", error: "Invalid request origin." },
      { status: 403, headers: SECRET_NO_STORE_HEADERS },
    );
  }

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return NextResponse.json(
      {
        ok: false,
        code: "UNSUPPORTED_MEDIA_TYPE",
        error: "Content-Type must be application/json.",
      },
      { status: 415, headers: SECRET_NO_STORE_HEADERS },
    );
  }

  let user: AuthenticatedUser;
  try {
    user = await (deps?.requireUser ?? requireMemberAccess)();
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 401;
    return NextResponse.json(
      {
        ok: false,
        code: status === 403 ? "FORBIDDEN" : "UNAUTHORIZED",
        error: "Authentication required.",
      },
      { status, headers: SECRET_NO_STORE_HEADERS },
    );
  }

  const ctx = getRequestContextFromRequest(request);
  const result: SecretAccessResult = await (
    deps?.accessSecret ?? accessCredentialFieldSecretService
  )(
    user,
    {
      credentialPublicId: params.publicId,
      fieldPublicId: params.fieldPublicId,
      mode,
    },
    ctx,
  );

  if (!result.ok || !result.data) {
    return NextResponse.json(
      {
        ok: false,
        code: result.code ?? "SECRET_ACCESS_DENIED",
        error: result.error ?? "Unable to access secret.",
      },
      { status: result.httpStatus, headers: SECRET_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      data: result.data,
    },
    { status: 200, headers: SECRET_NO_STORE_HEADERS },
  );
}
