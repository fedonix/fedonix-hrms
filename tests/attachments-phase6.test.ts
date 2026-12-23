import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
  ATTACHMENT_TRANSACTION_TYPES,
} from "@/lib/constants/enums";
import type { CloudinaryConfig } from "@/lib/env";
import {
  buildReceiptSignRequestSchema,
  deleteReceiptAttachmentSchema,
  finalizeReceiptAttachmentSchema,
  formatFileSize,
  sanitizeReceiptFilename,
} from "@/lib/validators/attachments";
import {
  resolveReceiptMimeType,
  validateReceiptFileClient,
} from "@/lib/client/receipt-upload";
import { buildSafeAttachmentAuditMetadata } from "@/server/audit";
import {
  createReceiptUploadSignature,
  createUploadGrantToken,
  destroyCloudinaryAsset,
  isValidSignedReceiptUrl,
  verifyUploadGrantToken,
} from "@/server/cloudinary";
import { AuthError } from "@/server/auth/guards";

const mockRequireMemberAccess = vi.fn();

vi.mock("@/server/auth/guards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/guards")>();
  return {
    ...actual,
    requireMemberAccess: (...args: unknown[]) =>
      mockRequireMemberAccess(...args),
  };
});

const TEST_CLOUD_CONFIG: CloudinaryConfig = {
  cloudName: "fedonix-qa-cloud",
  apiKey: "998877665544332",
  apiSecret: "super-secret-do-not-leak-abcdef123456",
  folderPrefix: "fedonix-hrms",
  signatureAlgorithm: "sha256",
  maxReceiptFileSizeBytes: DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
};

const TEST_GRANT_SECRET = "test-grant-secret-at-least-32-characters-long-123";
const SAMPLE_TX_PUBLIC_ID = "01JABCDEFGHJKMNPQRSTVWXYZ1";

describe("Phase 6 Receipt & Attachment Unit + Security Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. Validation, file types, size limits, and filename sanitization", () => {
    it("accepts PDF, JPG, PNG, WEBP up to 10 MB and rejects disallowed MIME types and oversized files", () => {
      const schema = buildReceiptSignRequestSchema(
        DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
      );

      for (const mimeType of [
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp",
      ] as const) {
        const ok = schema.safeParse({
          transactionType: "PROJECT_PAYMENT",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          originalFilename: "invoice_2026.pdf",
          mimeType,
          fileSizeBytes: DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
        });
        expect(ok.success, `Expected ${mimeType} at exact 10 MB to pass`).toBe(
          true,
        );
      }

      // Disallowed file types
      for (const badMime of [
        "text/html",
        "application/javascript",
        "image/svg+xml",
        "application/zip",
        "image/gif",
      ]) {
        const res = schema.safeParse({
          transactionType: "COMPANY_EXPENSE",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          originalFilename: "payload.svg",
          mimeType: badMime,
          fileSizeBytes: 1024,
        });
        expect(res.success).toBe(false);
      }

      // Over 10 MB rejected
      expect(
        schema.safeParse({
          transactionType: "PROJECT_EXPENSE",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          originalFilename: "huge.pdf",
          mimeType: "application/pdf",
          fileSizeBytes: DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES + 1,
        }).success,
      ).toBe(false);

      // Zero bytes rejected
      expect(
        schema.safeParse({
          transactionType: "SALARY_PAYMENT",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          originalFilename: "empty.png",
          mimeType: "image/png",
          fileSizeBytes: 0,
        }).success,
      ).toBe(false);
    });

    it("sanitizes directory traversal and control characters in filenames and formats sizes", () => {
      expect(sanitizeReceiptFilename("../../etc/passwd\r\n")).toBe("passwd");
      expect(sanitizeReceiptFilename("C:\\Users\\test\\bill.pdf")).toBe(
        "bill.pdf",
      );
      expect(sanitizeReceiptFilename("   ")).toBe("receipt");
      expect(formatFileSize(512)).toBe("512 B");
      expect(formatFileSize(2048)).toBe("2.0 KB");
      expect(formatFileSize(5 * 1024 * 1024)).toBe("5.00 MB");
    });

    it("validates files accurately on the client including mobile extension fallback", () => {
      const pdfFile = new File(["%PDF-1.4"], "receipt.pdf", {
        type: "application/pdf",
      });
      expect(validateReceiptFileClient(pdfFile)).toEqual({
        ok: true,
        mimeType: "application/pdf",
      });

      // Some mobile browsers send empty MIME for .webp
      const emptyMimeWebp = new File(["RIFF"], "slip.webp", { type: "" });
      expect(resolveReceiptMimeType(emptyMimeWebp)).toBe("image/webp");
      expect(validateReceiptFileClient(emptyMimeWebp)).toEqual({
        ok: true,
        mimeType: "image/webp",
      });

      const badExe = new File(["MZ"], "malware.exe", {
        type: "application/octet-stream",
      });
      expect(validateReceiptFileClient(badExe).ok).toBe(false);

      const emptyFile = new File([], "zero.png", { type: "image/png" });
      expect(validateReceiptFileClient(emptyFile).ok).toBe(false);
    });
  });

  describe("2. Server-signed Cloudinary receipts, grant tokens, and URL verification", () => {
    it("signs image uploads to /image/upload and PDF uploads to /raw/upload with unpredictable ULID public_ids", () => {
      const imgSigned = createReceiptUploadSignature(
        {
          actorUserId: 1,
          transactionType: "PROJECT_PAYMENT",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          originalFilename: "upi-proof.png",
          mimeType: "image/png",
        },
        TEST_CLOUD_CONFIG,
        1766000000,
        TEST_GRANT_SECRET,
      );

      expect(imgSigned).not.toBeNull();
      expect(imgSigned!.uploadUrl).toBe(
        "https://api.cloudinary.com/v1_1/fedonix-qa-cloud/image/upload",
      );
      expect(imgSigned!.resourceType).toBe("image");
      expect(imgSigned!.allowedFormats).toBe("jpg,jpeg,png,webp");
      expect(imgSigned!.publicId).toBe(
        `fedonix-hrms/receipts/project_payment/${imgSigned!.attachmentPublicId}`,
      );
      expect(imgSigned!.signature).toMatch(/^[a-f0-9]{64}$/);
      // Never exposes apiSecret anywhere in signed payload
      expect(JSON.stringify(imgSigned)).not.toContain(
        TEST_CLOUD_CONFIG.apiSecret,
      );

      const pdfSigned = createReceiptUploadSignature(
        {
          actorUserId: 2,
          transactionType: "SALARY_PAYMENT",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          originalFilename: "payslip-dec.pdf",
          mimeType: "application/pdf",
        },
        TEST_CLOUD_CONFIG,
        1766000000,
        TEST_GRANT_SECRET,
      );

      expect(pdfSigned).not.toBeNull();
      expect(pdfSigned!.uploadUrl).toBe(
        "https://api.cloudinary.com/v1_1/fedonix-qa-cloud/raw/upload",
      );
      expect(pdfSigned!.resourceType).toBe("raw");
      expect(pdfSigned!.allowedFormats).toBeUndefined();
      expect(pdfSigned!.publicId).toBe(
        `fedonix-hrms/receipts/salary_payment/${pdfSigned!.attachmentPublicId}.pdf`,
      );
    });

    it("verifies valid upload grant tokens and rejects tampered, expired, or wrong-secret tokens", () => {
      const signed = createReceiptUploadSignature(
        {
          actorUserId: 3,
          transactionType: "COMPANY_EXPENSE",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          originalFilename: "rent.pdf",
          mimeType: "application/pdf",
        },
        TEST_CLOUD_CONFIG,
        1766000000,
        TEST_GRANT_SECRET,
      )!;

      const verified = verifyUploadGrantToken(
        signed.uploadGrantToken,
        TEST_GRANT_SECRET,
        1766000100,
      );
      expect(verified).not.toBeNull();
      expect(verified!.actorUserId).toBe(3);
      expect(verified!.transactionType).toBe("COMPANY_EXPENSE");
      expect(verified!.cloudinaryPublicId).toBe(signed.publicId);

      // Tampered payload rejected
      const [payloadB64, sigB64] = signed.uploadGrantToken.split(".");
      const decoded = JSON.parse(
        Buffer.from(payloadB64!, "base64url").toString("utf8"),
      );
      decoded.actorUserId = 1;
      const forgedToken = `${Buffer.from(JSON.stringify(decoded)).toString("base64url")}.${sigB64}`;
      expect(
        verifyUploadGrantToken(forgedToken, TEST_GRANT_SECRET, 1766000100),
      ).toBeNull();

      // Expired token rejected
      expect(
        verifyUploadGrantToken(
          signed.uploadGrantToken,
          TEST_GRANT_SECRET,
          1766000000 + 20 * 60,
        ),
      ).toBeNull();

      // Wrong secret rejected
      expect(
        verifyUploadGrantToken(
          signed.uploadGrantToken,
          "different-secret-key-that-does-not-match-at-all",
          1766000100,
        ),
      ).toBeNull();
    });

    it("strictly validates finalized Cloudinary receipt URLs against server-assigned public_id", () => {
      const publicId =
        "fedonix-hrms/receipts/project_expense/01JABCDEFGHJKMNPQRSTVWXYZ9";
      expect(
        isValidSignedReceiptUrl(
          `https://res.cloudinary.com/fedonix-qa-cloud/image/upload/v1766000000/${publicId}.jpg`,
          publicId,
          "image",
          TEST_CLOUD_CONFIG,
        ),
      ).toBe(true);

      // Different public_id injected by attacker -> rejected
      expect(
        isValidSignedReceiptUrl(
          "https://res.cloudinary.com/fedonix-qa-cloud/image/upload/v1766000000/fedonix-hrms/receipts/project_expense/OTHER_ID.jpg",
          publicId,
          "image",
          TEST_CLOUD_CONFIG,
        ),
      ).toBe(false);

      // Wrong cloud name -> rejected
      expect(
        isValidSignedReceiptUrl(
          `https://res.cloudinary.com/evil-cloud/image/upload/v1/${publicId}.jpg`,
          publicId,
          "image",
          TEST_CLOUD_CONFIG,
        ),
      ).toBe(false);

      // Query string smuggling -> rejected
      expect(
        isValidSignedReceiptUrl(
          `https://res.cloudinary.com/fedonix-qa-cloud/image/upload/v1/${publicId}.jpg?foo=bar`,
          publicId,
          "image",
          TEST_CLOUD_CONFIG,
        ),
      ).toBe(false);

      // Raw PDF URL exact match
      const pdfPublicId =
        "fedonix-hrms/receipts/other_income/01JABCDEFGHJKMNPQRSTVWXYZ8.pdf";
      expect(
        isValidSignedReceiptUrl(
          `https://res.cloudinary.com/fedonix-qa-cloud/raw/upload/v1766000000/${pdfPublicId}`,
          pdfPublicId,
          "raw",
          TEST_CLOUD_CONFIG,
        ),
      ).toBe(true);
    });

    it("covers all five financial transaction types", () => {
      expect(ATTACHMENT_TRANSACTION_TYPES).toEqual([
        "PROJECT_PAYMENT",
        "PROJECT_EXPENSE",
        "COMPANY_EXPENSE",
        "OTHER_INCOME",
        "SALARY_PAYMENT",
      ]);
    });
  });

  describe("3. Cloudinary destroy API handling & failure safety", () => {
    it("treats Cloudinary 'ok' and 'not found' as idempotent deletion success", async () => {
      const okFetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ result: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const resOk = await destroyCloudinaryAsset(
        "fedonix-hrms/receipts/company_expense/01JABCDEFGHJKMNPQRSTVWXYZ1",
        "image",
        TEST_CLOUD_CONFIG,
        okFetch as unknown as typeof fetch,
        1766000000,
      );
      expect(resOk).toEqual({ ok: true, result: "ok" });

      const notFoundFetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ result: "not found" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const resNotFound = await destroyCloudinaryAsset(
        "fedonix-hrms/receipts/company_expense/01JABCDEFGHJKMNPQRSTVWXYZ1.pdf",
        "raw",
        TEST_CLOUD_CONFIG,
        notFoundFetch as unknown as typeof fetch,
        1766000000,
      );
      expect(resNotFound).toEqual({ ok: true, result: "not found" });
    });

    it("returns sanitized error on Cloudinary 500 or network failure without leaking secrets", async () => {
      const failFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: "Upstream storage unavailable" } }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        ),
      );
      const resFail = await destroyCloudinaryAsset(
        "fedonix-hrms/receipts/company_expense/01JABCDEFGHJKMNPQRSTVWXYZ1",
        "image",
        TEST_CLOUD_CONFIG,
        failFetch as unknown as typeof fetch,
      );
      expect(resFail.ok).toBe(false);
      expect(resFail.error).toContain("Upstream storage unavailable");
      expect(resFail.error).not.toContain(TEST_CLOUD_CONFIG.apiSecret);
      expect(resFail.error).not.toContain(TEST_CLOUD_CONFIG.apiKey);

      const netFailFetch = vi
        .fn()
        .mockRejectedValue(new Error("ECONNRESET talking to storage"));
      const resNet = await destroyCloudinaryAsset(
        "fedonix-hrms/receipts/company_expense/01JABCDEFGHJKMNPQRSTVWXYZ1",
        "image",
        TEST_CLOUD_CONFIG,
        netFailFetch as unknown as typeof fetch,
      );
      expect(resNet.ok).toBe(false);
      expect(resNet.error).toContain("ECONNRESET");
    });
  });

  describe("4. Audit metadata scrubbing & unauthorized API route rejection", () => {
    it("allowlists attachment audit metadata and omits Cloudinary URLs, public_ids, and secrets", () => {
      const meta = buildSafeAttachmentAuditMetadata({
        attachmentPublicId: SAMPLE_TX_PUBLIC_ID,
        transactionType: "PROJECT_PAYMENT",
        transactionPublicId: SAMPLE_TX_PUBLIC_ID,
        originalFilename: "receipt.pdf",
        fileFormat: "pdf",
        fileSizeBytes: 12345,
        resourceType: "raw",
        deleteReason: "Duplicate upload",
        deleteAttempts: 1,
      });

      expect(meta).toEqual({
        attachmentPublicId: SAMPLE_TX_PUBLIC_ID,
        transactionType: "PROJECT_PAYMENT",
        transactionPublicId: SAMPLE_TX_PUBLIC_ID,
        originalFilename: "receipt.pdf",
        fileFormat: "pdf",
        fileSizeBytes: 12345,
        resourceType: "raw",
        deleteReason: "Duplicate upload",
        deleteAttempts: 1,
      });
      expect(Object.keys(meta)).not.toContain("secureUrl");
      expect(Object.keys(meta)).not.toContain("cloudinaryPublicId");
      expect(Object.keys(meta)).not.toContain("signature");
    });

    it("rejects unauthenticated requests across all attachment API endpoints with 401 and no-store headers", async () => {
      mockRequireMemberAccess.mockRejectedValue(
        new AuthError("UNAUTHORIZED", "Authentication required."),
      );

      const signRoute = await import("@/app/api/attachments/sign/route");
      const listFinalizeRoute = await import("@/app/api/attachments/route");
      const deleteRoute = await import(
        "@/app/api/attachments/[publicId]/route"
      );
      const fileRoute = await import(
        "@/app/api/attachments/[publicId]/file/route"
      );

      const signRes = await signRoute.POST(
        new Request("http://localhost:3000/api/attachments/sign", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
            Host: "localhost:3000",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(signRes.status).toBe(401);
      expect(signRes.headers.get("cache-control")).toContain("no-store");

      const listRes = await listFinalizeRoute.GET(
        new Request(
          `http://localhost:3000/api/attachments?transactionType=PROJECT_PAYMENT&transactionPublicId=${SAMPLE_TX_PUBLIC_ID}`,
        ),
      );
      expect(listRes.status).toBe(401);

      const finalizeRes = await listFinalizeRoute.POST(
        new Request("http://localhost:3000/api/attachments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
            Host: "localhost:3000",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(finalizeRes.status).toBe(401);

      const delRes = await deleteRoute.DELETE(
        new Request(
          `http://localhost:3000/api/attachments/${SAMPLE_TX_PUBLIC_ID}`,
          {
            method: "DELETE",
            headers: {
              "Content-Type": "application/json",
              Origin: "http://localhost:3000",
              Host: "localhost:3000",
            },
            body: JSON.stringify({}),
          },
        ),
        { params: Promise.resolve({ publicId: SAMPLE_TX_PUBLIC_ID }) },
      );
      expect(delRes.status).toBe(401);

      const fileRes = await fileRoute.GET(
        new Request(
          `http://localhost:3000/api/attachments/${SAMPLE_TX_PUBLIC_ID}/file?transactionType=PROJECT_PAYMENT&transactionPublicId=${SAMPLE_TX_PUBLIC_ID}`,
        ),
        { params: Promise.resolve({ publicId: SAMPLE_TX_PUBLIC_ID }) },
      );
      expect(fileRes.status).toBe(401);
    });

    it("rejects cross-origin CSRF POST/DELETE requests with 403", async () => {
      const signRoute = await import("@/app/api/attachments/sign/route");
      const deleteRoute = await import(
        "@/app/api/attachments/[publicId]/route"
      );

      const csrfSign = await signRoute.POST(
        new Request("http://localhost:3000/api/attachments/sign", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://evil.example.com",
            Host: "localhost:3000",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(csrfSign.status).toBe(403);

      const csrfDel = await deleteRoute.DELETE(
        new Request(
          `http://localhost:3000/api/attachments/${SAMPLE_TX_PUBLIC_ID}`,
          {
            method: "DELETE",
            headers: {
              "Content-Type": "application/json",
              Origin: "https://evil.example.com",
              Host: "localhost:3000",
            },
            body: JSON.stringify({}),
          },
        ),
        { params: Promise.resolve({ publicId: SAMPLE_TX_PUBLIC_ID }) },
      );
      expect(csrfDel.status).toBe(403);
    });

    it("validates finalize & delete request schemas strictly", () => {
      expect(
        finalizeReceiptAttachmentSchema.safeParse({
          uploadGrantToken: createUploadGrantToken(
            {
              v: 1,
              attachmentPublicId: SAMPLE_TX_PUBLIC_ID,
              actorUserId: 1,
              transactionType: "PROJECT_PAYMENT",
              transactionPublicId: SAMPLE_TX_PUBLIC_ID,
              cloudinaryPublicId: "fedonix-hrms/receipts/project_payment/test",
              resourceType: "image",
              mimeType: "image/png",
              fileFormat: "png",
              originalFilename: "a.png",
              maxFileSizeBytes: 10000,
              exp: Math.floor(Date.now() / 1000) + 600,
            },
            TEST_GRANT_SECRET,
          ),
          secureUrl: "https://evil.example.com/a.png",
          bytes: 500,
          format: "png",
          resourceType: "image",
        }).success,
      ).toBe(false);

      expect(
        deleteReceiptAttachmentSchema.safeParse({
          attachmentPublicId: SAMPLE_TX_PUBLIC_ID,
          transactionType: "COMPANY_EXPENSE",
          transactionPublicId: SAMPLE_TX_PUBLIC_ID,
          deleteReason: "no", // < 3 chars
        }).success,
      ).toBe(false);
    });
  });
});
