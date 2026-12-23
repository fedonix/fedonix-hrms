import { NextResponse } from "next/server";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import {
  PortfolioImageServiceError,
  signPortfolioImageUploadService,
} from "@/server/services/portfolio-images";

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

  let user;
  try {
    user = await requireMemberAccess();
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 401;
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const ctx = getRequestContextFromRequest(request);
    const signed = await signPortfolioImageUploadService(user, body, ctx);
    return NextResponse.json(
      { ok: true, data: signed },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof PortfolioImageServiceError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: false, error: "Unable to authorize portfolio image upload." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
