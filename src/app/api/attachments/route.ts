import { NextResponse } from "next/server";
import { listAttachmentsQuerySchema } from "@/lib/validators/attachments";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import {
  getRequestContextFromRequest,
  verifyCsrfOrigin,
} from "@/server/auth/request-context";
import { listAttachmentsForTransaction } from "@/server/queries/attachments";
import {
  AttachmentServiceError,
  finalizeReceiptAttachmentService,
} from "@/server/services/attachments";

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

  const url = new URL(request.url);
  const parsed = listAttachmentsQuerySchema.safeParse({
    transactionType: url.searchParams.get("transactionType") ?? "",
    transactionPublicId: url.searchParams.get("transactionPublicId") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error:
          parsed.error.issues[0]?.message ?? "Invalid transaction parameters.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const result = await listAttachmentsForTransaction(
      parsed.data.transactionType,
      parsed.data.transactionPublicId,
    );

    if (!result) {
      return NextResponse.json(
        { ok: false, error: "Financial transaction not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Failed to load receipt attachments." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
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
    const created = await finalizeReceiptAttachmentService(user, body, ctx);
    return NextResponse.json(
      { ok: true, data: created },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof AttachmentServiceError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: false, error: "Failed to save receipt attachment." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
