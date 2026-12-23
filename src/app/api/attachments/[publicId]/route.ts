import { NextResponse } from "next/server";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import {
  AttachmentServiceError,
  deleteReceiptAttachmentService,
} from "@/server/services/attachments";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

export async function DELETE(
  request: Request,
  context: { params: Promise<{ publicId: string }> },
) {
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

  const { publicId } = await context.params;

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const ctx = getRequestContextFromRequest(request);
    const result = await deleteReceiptAttachmentService(
      user,
      {
        attachmentPublicId: publicId,
        transactionType: body.transactionType,
        transactionPublicId: body.transactionPublicId,
        deleteReason: body.deleteReason,
      },
      ctx,
    );

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof AttachmentServiceError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: false, error: "Failed to remove receipt attachment." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
