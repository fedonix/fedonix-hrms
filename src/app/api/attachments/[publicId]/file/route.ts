import { NextResponse } from "next/server";
import { getCloudinaryConfig } from "@/lib/env";
import { listAttachmentsQuerySchema } from "@/lib/validators/attachments";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getAttachmentForFileDelivery } from "@/server/queries/attachments";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

function buildContentDisposition(filename: string, asDownload: boolean): string {
  const safeAscii = filename
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\;\r\n]/g, "_")
    .slice(0, 150) || "receipt";
  const encoded = encodeURIComponent(filename.slice(0, 180));
  const mode = asDownload ? "attachment" : "inline";
  return `${mode}; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> },
) {
  try {
    await requireMemberAccess();
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 401;
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  const { publicId } = await context.params;
  if (!publicId || publicId.length !== 26) {
    return NextResponse.json(
      { ok: false, error: "Invalid attachment identifier." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const url = new URL(request.url);
  const parsed = listAttachmentsQuerySchema.safeParse({
    transactionType: url.searchParams.get("transactionType") ?? "",
    transactionPublicId: url.searchParams.get("transactionPublicId") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Invalid transaction parameters." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const record = await getAttachmentForFileDelivery(
    publicId,
    parsed.data.transactionType,
    parsed.data.transactionPublicId,
  );

  if (!record) {
    return NextResponse.json(
      { ok: false, error: "Receipt attachment not found." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  // SSRF guard: ensure stored URL points strictly to our configured Cloudinary cloud
  const config = getCloudinaryConfig();
  if (!config) {
    return NextResponse.json(
      { ok: false, error: "Cloudinary storage is not configured." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const parsedAssetUrl = new URL(record.secureUrl);
    if (
      parsedAssetUrl.protocol !== "https:" ||
      parsedAssetUrl.hostname !== "res.cloudinary.com" ||
      !parsedAssetUrl.pathname.startsWith(`/${config.cloudName}/`)
    ) {
      return NextResponse.json(
        { ok: false, error: "Stored receipt reference failed verification." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Stored receipt reference is invalid." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(record.secureUrl, {
      method: "GET",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Unable to retrieve receipt file from storage." },
      { status: 502, headers: NO_STORE_HEADERS },
    );
  }

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { ok: false, error: "Receipt file could not be loaded from storage." },
      { status: upstream.status === 404 ? 404 : 502, headers: NO_STORE_HEADERS },
    );
  }

  const asDownload = url.searchParams.get("download") === "1";

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      ...NO_STORE_HEADERS,
      "Content-Type": record.mimeType,
      "Content-Disposition": buildContentDisposition(
        record.originalFilename,
        asDownload,
      ),
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}
