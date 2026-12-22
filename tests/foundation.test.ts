import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkDatabaseHealth } from "@/db";
import { formatPaiseToInr, parseInrToPaise } from "@/lib/validators/auth";
import { scrubAuditMetadata } from "@/server/audit";
import {
  cloudinarySignRequestSchema,
  createCloudinaryUploadSignature,
  isValidCloudinaryAssetReference,
} from "@/server/cloudinary";

describe("Audit Scrubbing, Cloudinary Signing, Money Math & TiDB Migration Safety", () => {
  it("scrubs sensitive keys recursively from audit metadata", () => {
    const clean = scrubAuditMetadata({
      username: "dev1",
      password: "SecretPassword123!",
      nested: {
        apiKey: "live_key_123",
        plainValue: "super-secret",
        safeField: "visible",
      },
    });

    expect(clean?.username).toBe("dev1");
    expect(clean?.password).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>).apiKey).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>).plainValue).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>).safeField).toBe("visible");
  });

  it("handles Cloudinary signing safely when unconfigured and signs strictly when configured", () => {
    expect(createCloudinaryUploadSignature("portfolio", null)).toBeNull();

    const cfg = {
      cloudName: "fedonix-demo",
      apiKey: "1234567890",
      apiSecret: "server-only-secret-value",
      folderPrefix: "fedonix",
    };

    const signed = createCloudinaryUploadSignature("portfolio", cfg, 1766000000);
    expect(signed).not.toBeNull();
    expect(signed?.folder).toBe("fedonix/portfolio");
    expect(signed?.uploadUrl).toBe(
      "https://api.cloudinary.com/v1_1/fedonix-demo/image/upload",
    );
    expect(signed?.signature).toMatch(/^[a-f0-9]{64}$/);
    // Ensure API secret is never returned in signed payload
    expect(JSON.stringify(signed)).not.toContain(cfg.apiSecret);

    // MIME & file size validation
    expect(
      cloudinarySignRequestSchema.safeParse({
        purpose: "receipt",
        mimeType: "image/webp",
        fileSizeBytes: 1_024_000,
      }).success,
    ).toBe(true);

    expect(
      cloudinarySignRequestSchema.safeParse({
        purpose: "receipt",
        mimeType: "image/svg+xml",
        fileSizeBytes: 1024,
      }).success,
    ).toBe(false);

    expect(
      cloudinarySignRequestSchema.safeParse({
        purpose: "portfolio",
        mimeType: "image/png",
        fileSizeBytes: 6 * 1024 * 1024,
      }).success,
    ).toBe(false);

    // Asset reference validation
    expect(
      isValidCloudinaryAssetReference(
        "https://res.cloudinary.com/fedonix-demo/image/upload/v1/fedonix/portfolio/site1.webp",
        "fedonix/portfolio/site1",
        "portfolio",
        cfg,
      ),
    ).toBe(true);

    expect(
      isValidCloudinaryAssetReference(
        "https://evil.example.com/fedonix-demo/image/upload/v1/fedonix/portfolio/site1.webp",
        "fedonix/portfolio/site1",
        "portfolio",
        cfg,
      ),
    ).toBe(false);
  });

  it("parses INR strings to exact integer paise without floating-point drift", () => {
    expect(parseInrToPaise("15000")).toBe(1_500_000);
    expect(parseInrToPaise("19.99")).toBe(1999);
    expect(parseInrToPaise("0.5")).toBe(50);
    expect(formatPaiseToInr(1_500_000)).toContain("15,000.00");
  });

  it("handles unconfigured database connectivity failure safely without leaking credentials", async () => {
    const prevUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "";
    try {
      const health = await checkDatabaseHealth();
      expect(health.ok).toBe(false);
      expect(health.message).toBe("Database connectivity check failed.");
      expect(JSON.stringify(health)).not.toContain("mysql://");
    } finally {
      if (prevUrl !== undefined) {
        process.env.DATABASE_URL = prevUrl;
      } else {
        delete process.env.DATABASE_URL;
      }
    }
  });

  it("verifies generated Drizzle SQL migration is TiDB-compatible", () => {
    const migrationsDir = path.resolve(process.cwd(), "src/db/migrations");
    const sqlFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"));
    expect(sqlFiles.length).toBeGreaterThanOrEqual(1);

    const sqlContent = fs.readFileSync(
      path.join(migrationsDir, sqlFiles[0]!),
      "utf8",
    );

    expect(sqlContent).toContain("CREATE TABLE `users`");
    expect(sqlContent).toContain("CREATE TABLE `sessions`");
    expect(sqlContent).toContain("CREATE TABLE `audit_logs`");
    expect(sqlContent).toContain("CREATE TABLE `system_settings`");
    expect(sqlContent).toContain("bigint unsigned AUTO_INCREMENT NOT NULL");
    expect(sqlContent).toContain("DEFAULT CURRENT_TIMESTAMP");
    // TiDB rejects parenthesized DEFAULT (now()) on TIMESTAMP columns
    expect(sqlContent).not.toContain("DEFAULT (now())");
  });
});
