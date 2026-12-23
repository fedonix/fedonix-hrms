import { NextResponse } from "next/server";
import { AUDIT_ACTIONS, writeAuditLog } from "@/server/audit";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import {
  cloudinarySignRequestSchema,
  createCloudinaryUploadSignature,
} from "@/server/cloudinary";
import {
  assertUploadSignRateLimit,
  AttachmentServiceError,
} from "@/server/services/attachments";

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

  const parsed = cloudinarySignRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid upload metadata.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const ctx = getRequestContextFromRequest(request);
  try {
    await assertUploadSignRateLimit(user, ctx);
  } catch (error) {
    if (error instanceof AttachmentServiceError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status, headers: NO_STORE_HEADERS },
      );
    }
  }

  const signed = createCloudinaryUploadSignature(parsed.data.purpose);
  if (!signed) {
    return NextResponse.json(
      {
        ok: false,
        code: "CLOUDINARY_UNCONFIGURED",
        error:
          "Cloudinary credentials are not configured in this environment. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    await writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      action: AUDIT_ACTIONS.CLOUDINARY_UPLOAD_SIGNED,
      entityType: "CLOUDINARY_UPLOAD",
      entityId: parsed.data.purpose,
      metadata: {
        purpose: parsed.data.purpose,
        mimeType: parsed.data.mimeType,
        fileSizeBytes: parsed.data.fileSizeBytes,
        folder: signed.folder,
      },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  } catch {
    // Non-fatal if audit write fails after signature calculation
  }

  return NextResponse.json(
    { ok: true, data: signed },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
