import { describe, expect, it } from "vitest";
import {
  createCredentialSchema,
  updateCredentialSchema,
} from "@/lib/validators/credentials";

const CLIENT_ULID = "01JCLIENT00000000000000001";
const PROJECT_ULID = "01JPROJECT0000000000000001";
const CRED_ULID = "01JCREDENTIAL0000000000001";

describe("Phase 3 Credential Validation & Custom Field Security Rules", () => {
  it("requires a valid client, allows optional project, and does not require username or password", () => {
    const apiOnly = createCredentialSchema.safeParse({
      clientPublicId: CLIENT_ULID,
      projectPublicId: "",
      name: "Razorpay Live API",
      platform: "Razorpay",
      customFields: [
        { label: "API Key", fieldType: "SECRET", value: "rzp_live_abc123" },
        { label: "API Secret", fieldType: "SECRET", value: "rzp_sec_xyz789" },
      ],
    });
    expect(apiOnly.success).toBe(true);
    if (!apiOnly.success) return;
    expect(apiOnly.data.projectPublicId).toBeNull();
    expect(apiOnly.data.username).toBeNull();
    expect(apiOnly.data.password).toBeNull();
    expect(apiOnly.data.customFields[0]?.isEncrypted).toBe(true);
    expect(apiOnly.data.customFields[1]?.isEncrypted).toBe(true);

    const missingClient = createCredentialSchema.safeParse({
      clientPublicId: "",
      name: "No Client Cred",
      platform: "Hostinger",
    });
    expect(missingClient.success).toBe(false);
  });

  it("forces isEncrypted=true for SECRET custom fields even if caller sends isEncrypted=false", () => {
    const parsed = createCredentialSchema.safeParse({
      clientPublicId: CLIENT_ULID,
      projectPublicId: PROJECT_ULID,
      name: "DB Access",
      platform: "TiDB Cloud",
      customFields: [
        {
          label: "DB Password",
          fieldType: "SECRET",
          isEncrypted: false,
          value: "s3cr3t!",
        },
        {
          label: "DB Host",
          fieldType: "TEXT",
          isEncrypted: false,
          value: "gateway01.tidbcloud.com",
        },
        {
          label: "Port",
          fieldType: "NUMBER",
          isEncrypted: false,
          value: "4000",
        },
        {
          label: "Console URL",
          fieldType: "URL",
          isEncrypted: false,
          value: "https://tidbcloud.com/console",
        },
        {
          label: "Admin Email",
          fieldType: "EMAIL",
          isEncrypted: false,
          value: "ops@example.com",
        },
      ],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.customFields[0]?.isEncrypted).toBe(true);
    expect(parsed.data.customFields[1]?.isEncrypted).toBe(false);
    expect(parsed.data.customFields[2]?.fieldType).toBe("NUMBER");
  });

  it("rejects unsafe URL schemes, malformed emails, and invalid numbers", () => {
    expect(
      createCredentialSchema.safeParse({
        clientPublicId: CLIENT_ULID,
        name: "XSS Login URL",
        platform: "WordPress",
        loginUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      createCredentialSchema.safeParse({
        clientPublicId: CLIENT_ULID,
        name: "Bad Custom URL",
        platform: "AWS",
        customFields: [
          { label: "Portal", fieldType: "URL", value: "data:text/html,hi" },
        ],
      }).success,
    ).toBe(false);

    expect(
      createCredentialSchema.safeParse({
        clientPublicId: CLIENT_ULID,
        name: "Bad Number",
        platform: "Postgres",
        customFields: [
          { label: "Port", fieldType: "NUMBER", value: "not-a-number" },
        ],
      }).success,
    ).toBe(false);

    expect(
      createCredentialSchema.safeParse({
        clientPublicId: CLIENT_ULID,
        name: "Bad Recovery Email",
        platform: "Gmail",
        recoveryEmail: "bad-email",
      }).success,
    ).toBe(false);
  });

  it("validates edit modes (KEEP_EXISTING, REPLACE, CLEAR) and optimistic expectedRecordVersion", () => {
    const validEdit = updateCredentialSchema.safeParse({
      credentialPublicId: CRED_ULID,
      expectedRecordVersion: 2,
      clientPublicId: CLIENT_ULID,
      projectPublicId: null,
      name: "Updated Cred",
      platform: "Hostinger",
      password: { mode: "KEEP_EXISTING" },
      recoveryEmail: { mode: "CLEAR" },
      notes: { mode: "REPLACE", value: "Updated internal note" },
    });
    expect(validEdit.success).toBe(true);

    const missingReplaceValue = updateCredentialSchema.safeParse({
      credentialPublicId: CRED_ULID,
      expectedRecordVersion: 2,
      clientPublicId: CLIENT_ULID,
      name: "Missing Replace",
      platform: "Hostinger",
      password: { mode: "REPLACE", value: "   " },
    });
    expect(missingReplaceValue.success).toBe(false);
  });
});
