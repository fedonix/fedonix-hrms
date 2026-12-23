import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import type { CloudinaryConfig } from "@/lib/env";
import {
  finalizePortfolioImageSchema,
  MAX_PORTFOLIO_IMAGE_BYTES,
  signPortfolioImageSchema,
} from "@/lib/validators/portfolio";
import {
  createPortfolioImageUploadSignature,
  isValidSignedPortfolioImageUrl,
  verifyPortfolioUploadGrantToken,
} from "@/server/cloudinary";
import { GET as listRoute, POST as finalizeRoute } from "@/app/api/portfolio/images/route";
import { POST as signRoute } from "@/app/api/portfolio/images/sign/route";
import { DELETE as deleteRoute } from "@/app/api/portfolio/images/[publicId]/route";

const TEST_CFG: CloudinaryConfig = {
  cloudName: "fedonix-test-cloud",
  apiKey: "1234567890",
  apiSecret: "test-secret-never-logged",
  folderPrefix: "fedonix",
  signatureAlgorithm: "sha256",
  maxReceiptFileSizeBytes: 10 * 1024 * 1024,
};

const GRANT_SECRET = "test-grant-secret-at-least-32-chars-long";
const PORTFOLIO_ID = "01ARZ3NDEKTSV4RRFFQ69G5FAV";

describe("Phase 7 Stage 3 — Portfolio image validators, grants, URL validation & route auth", () => {
  it("accepts JPG/PNG/WEBP <= 5 MB and rejects SVG, HTML, PDF, and oversized files", () => {
    expect(
      signPortfolioImageSchema.safeParse({
        portfolioPublicId: PORTFOLIO_ID,
        originalFilename: "hero.webp",
        mimeType: "image/webp",
        fileSizeBytes: 1024 * 500,
      }).success,
    ).toBe(true);

    for (const mime of ["image/svg+xml", "application/pdf", "text/html", "application/x-msdownload"]) {
      expect(
        signPortfolioImageSchema.safeParse({
          portfolioPublicId: PORTFOLIO_ID,
          originalFilename: "bad.file",
          mimeType: mime,
          fileSizeBytes: 1000,
        }).success,
      ).toBe(false);
    }

    expect(
      signPortfolioImageSchema.safeParse({
        portfolioPublicId: PORTFOLIO_ID,
        originalFilename: "huge.png",
        mimeType: "image/png",
        fileSizeBytes: MAX_PORTFOLIO_IMAGE_BYTES + 1,
      }).success,
    ).toBe(false);
  });

  it("requires alt text on finalization", () => {
    expect(
      finalizePortfolioImageSchema.safeParse({
        portfolioPublicId: PORTFOLIO_ID,
        uploadGrantToken: "a".repeat(20),
        cloudinaryPublicId: "fedonix/portfolio/x/y",
        secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/x.webp",
        fileFormat: "webp",
        fileSizeBytes: 1200,
        altText: "",
      }).success,
    ).toBe(false);
  });

  it("signs portfolio uploads into dedicated portfolio folder and enforces grant expiry & tamper checks", () => {
    const now = 1766000000;
    const signed = createPortfolioImageUploadSignature(
      {
        actorUserId: 2,
        portfolioPublicId: PORTFOLIO_ID,
        mimeType: "image/webp",
      },
      TEST_CFG,
      now,
      GRANT_SECRET,
    )!;

    expect(signed.publicId).toBe(
      `fedonix/portfolio/${PORTFOLIO_ID}/${signed.imagePublicId}`,
    );
    expect(signed.publicId).not.toContain("receipts");
    expect(signed.uploadUrl).toBe(
      `https://api.cloudinary.com/v1_1/${TEST_CFG.cloudName}/image/upload`,
    );

    // Valid before expiry
    const grant = verifyPortfolioUploadGrantToken(
      signed.uploadGrantToken,
      GRANT_SECRET,
      now + 60,
    );
    expect(grant?.actorUserId).toBe(2);
    expect(grant?.portfolioPublicId).toBe(PORTFOLIO_ID);

    // Expired
    expect(
      verifyPortfolioUploadGrantToken(
        signed.uploadGrantToken,
        GRANT_SECRET,
        now + 20 * 60,
      ),
    ).toBeNull();

    // Tampered
    expect(
      verifyPortfolioUploadGrantToken(
        `${signed.uploadGrantToken}x`,
        GRANT_SECRET,
        now + 60,
      ),
    ).toBeNull();
  });

  it("rejects wrong Cloudinary cloud, wrong portfolio folder, receipt folder, or query-string URLs", () => {
    const imgId = "01ARZ3NDEKTSV4RRFFQ69G5FBW";
    const validPid = `fedonix/portfolio/${PORTFOLIO_ID}/${imgId}`;
    const validUrl = `https://res.cloudinary.com/${TEST_CFG.cloudName}/image/upload/v1766000000/${validPid}.webp`;

    expect(
      isValidSignedPortfolioImageUrl(validUrl, validPid, PORTFOLIO_ID, TEST_CFG),
    ).toBe(true);

    // Wrong folder (receipts)
    expect(
      isValidSignedPortfolioImageUrl(
        `https://res.cloudinary.com/${TEST_CFG.cloudName}/image/upload/v1/fedonix/receipts/x/${imgId}.webp`,
        `fedonix/receipts/x/${imgId}`,
        PORTFOLIO_ID,
        TEST_CFG,
      ),
    ).toBe(false);

    // Wrong portfolio ID
    expect(
      isValidSignedPortfolioImageUrl(
        validUrl,
        validPid,
        "01ARZ3NDEKTSV4RRFFQ69G5FZZ",
        TEST_CFG,
      ),
    ).toBe(false);

    // Wrong cloud
    expect(
      isValidSignedPortfolioImageUrl(
        `https://res.cloudinary.com/other-cloud/image/upload/v1/${validPid}.webp`,
        validPid,
        PORTFOLIO_ID,
        TEST_CFG,
      ),
    ).toBe(false);

    // Query string / traversal
    expect(
      isValidSignedPortfolioImageUrl(
        `${validUrl}?foo=bar`,
        validPid,
        PORTFOLIO_ID,
        TEST_CFG,
      ),
    ).toBe(false);
  });

  it("rejects unauthenticated requests to all portfolio image endpoints with 401 and no-store", async () => {
    const reqSign = new NextRequest("http://localhost:3000/api/portfolio/images/sign", {
      method: "POST",
      headers: { origin: "http://localhost:3000", host: "localhost:3000" },
      body: JSON.stringify({}),
    });
    const resSign = await signRoute(reqSign);
    expect(resSign.status).toBe(401);
    expect(resSign.headers.get("cache-control")).toContain("no-store");

    const resGet = await listRoute(
      new NextRequest(`http://localhost:3000/api/portfolio/images?portfolioPublicId=${PORTFOLIO_ID}`),
    );
    expect(resGet.status).toBe(401);

    const resFin = await finalizeRoute(
      new NextRequest("http://localhost:3000/api/portfolio/images", {
        method: "POST",
        headers: { origin: "http://localhost:3000", host: "localhost:3000" },
        body: JSON.stringify({}),
      }),
    );
    expect(resFin.status).toBe(401);

    const resDel = await deleteRoute(
      new NextRequest(`http://localhost:3000/api/portfolio/images/${PORTFOLIO_ID}`, {
        method: "DELETE",
        headers: { origin: "http://localhost:3000", host: "localhost:3000" },
        body: JSON.stringify({ portfolioPublicId: PORTFOLIO_ID }),
      }),
      { params: Promise.resolve({ publicId: PORTFOLIO_ID }) },
    );
    expect(resDel.status).toBe(401);
  });
});
