import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/guards";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      user: {
        publicId: user.publicId,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      },
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
