import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/db";
import { getCloudinaryConfig, isDatabaseConfigured } from "@/lib/env";
import { getCurrentUser } from "@/server/auth/guards";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

export async function GET() {
  const dbConfigured = isDatabaseConfigured();
  const cloudinaryConfigured = getCloudinaryConfig() !== null;

  if (!dbConfigured) {
    return NextResponse.json(
      {
        ok: false,
        status: "unconfigured",
        databaseConfigured: false,
        cloudinaryConfigured,
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const health = await checkDatabaseHealth();
  const currentUser = await getCurrentUser();
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";

  return NextResponse.json(
    {
      ok: health.ok,
      status: health.ok ? "healthy" : "degraded",
      databaseConfigured: true,
      cloudinaryConfigured,
      ...(isSuperAdmin
        ? {
            diagnostics: {
              latencyMs: health.latencyMs,
              foreignKeyChecksEnabled: health.foreignKeyChecksEnabled ?? false,
              errorCode: health.errorCode ?? null,
            },
          }
        : {}),
    },
    { status: health.ok ? 200 : 503, headers: NO_STORE_HEADERS },
  );
}
