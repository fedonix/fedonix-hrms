import { NextResponse } from "next/server";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import { getPortfolioProjectByPublicId } from "@/server/queries/portfolio";
import {
  finalizePortfolioImageService,
  PortfolioImageServiceError,
} from "@/server/services/portfolio-images";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

export async function GET(request: Request) {
  try {
    await requireMemberAccess();
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 401;
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  const portfolioPublicId =
    new URL(request.url).searchParams.get("portfolioPublicId") ?? "";
  if (portfolioPublicId.length !== 26) {
    return NextResponse.json(
      { ok: false, error: "Invalid portfolioPublicId." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const entry = await getPortfolioProjectByPublicId(portfolioPublicId);
  if (!entry) {
    return NextResponse.json(
      { ok: false, error: "Portfolio entry not found." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { ok: true, data: entry.images },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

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
    const created = await finalizePortfolioImageService(user, body, ctx);
    return NextResponse.json(
      { ok: true, data: created },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof PortfolioImageServiceError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: false, error: "Failed to save portfolio image." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
