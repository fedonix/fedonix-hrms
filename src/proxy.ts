import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production"
    ? "__Host-fedonix_session"
    : "fedonix_session";

const EXACT_PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/health",
  "/work",
]);

const PUBLIC_WORK_SLUG_PATTERN = /^\/work\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PUBLIC_SHARE_TOKEN_PATTERN = /^\/s\/[A-Za-z0-9_-]{43}$/;

export function isExactPublicRoute(pathname: string): boolean {
  if (EXACT_PUBLIC_PATHS.has(pathname)) return true;
  if (PUBLIC_WORK_SLUG_PATTERN.test(pathname)) return true;
  if (PUBLIC_SHARE_TOKEN_PATTERN.test(pathname)) return true;
  return false;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/brand/") ||
    pathname === "/favicon.ico" ||
    pathname === "/icon.png"
  ) {
    return NextResponse.next();
  }

  const hasSessionCookie = Boolean(
    request.cookies.get(SESSION_COOKIE_NAME)?.value,
  );

  // For API routes: attach strict no-store headers; full auth validation happens inside each Route Handler
  if (pathname.startsWith("/api/")) {
    const response = NextResponse.next();
    response.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    return response;
  }

  if (isExactPublicRoute(pathname)) {
    const response = NextResponse.next();
    if (PUBLIC_SHARE_TOKEN_PATTERN.test(pathname)) {
      response.headers.set("Referrer-Policy", "no-referrer");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return response;
  }

  // Fast network-boundary redirect when no session cookie is present.
  // Authoritative DB session verification always executes inside Server Components & Actions.
  if (!hasSessionCookie) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
