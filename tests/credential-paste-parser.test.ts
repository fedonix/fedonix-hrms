import { describe, expect, it } from "vitest";
import { parseCredentialPasteText } from "@/lib/credentials/credential-paste-parser";
import { createSimplifiedCredentialSchema } from "@/lib/validators/simplified-credentials";

describe("Deterministic Credential Paste Parser", () => {
  it("parses a single platform with label/value on the same line", () => {
    const input = `GitHub
Email: dev@example.com
Username: example-user
Password: dummy-password-123
Login URL: https://github.com/login`;

    const result = parseCredentialPasteText(input);
    expect(result.warnings).toEqual([]);
    expect(result.groups).toHaveLength(1);

    const group = result.groups[0]!;
    expect(group.name).toBe("GitHub");
    expect(group.loginUrl).toBe("https://github.com/login");
    expect(group.fields).toEqual([
      expect.objectContaining({
        fieldName: "Email",
        fieldValue: "dev@example.com",
        isSensitive: false,
      }),
      expect.objectContaining({
        fieldName: "Username",
        fieldValue: "example-user",
        isSensitive: false,
      }),
      expect.objectContaining({
        fieldName: "Password",
        fieldValue: "dummy-password-123",
        isSensitive: false,
      }),
    ]);
  });

  it("parses multiple platforms separated by single or multiple blank lines", () => {
    const input = `GitHub
Email: user1@example.com
Username: octo-demo
Password: pass-one

Cloudinary
Email: user2@example.com
Password: pass-two



TiDB
Email: user3@example.com
Password: pass-three`;

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(3);
    expect(result.groups.map((g) => g.name)).toEqual([
      "GitHub",
      "Cloudinary",
      "TiDB",
    ]);
    expect(result.groups[1]!.fields[1]).toMatchObject({
      fieldName: "Password",
      fieldValue: "pass-two",
      isSensitive: false,
    });
    expect(result.groups[2]!.fields[0]).toMatchObject({
      fieldName: "Email",
      fieldValue: "user3@example.com",
    });
  });

  it("parses multiple platforms without blank lines between them", () => {
    const input = `Acme Cloud
Email: admin@example.com
Password: secret-one
Supabase
Email: db@example.com
Password: secret-two`;

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(2);
    expect(result.groups[0]!.name).toBe("Acme Cloud");
    expect(result.groups[1]!.name).toBe("Supabase");
  });

  it("parses label and value on separate lines (Pattern B)", () => {
    const input = `DigitalOcean
Email
ops@example.com
Password
dummy-do-pass`;

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]!.name).toBe("DigitalOcean");
    expect(result.groups[0]!.fields).toEqual([
      expect.objectContaining({
        fieldName: "Email",
        fieldValue: "ops@example.com",
        isSensitive: false,
      }),
      expect.objectContaining({
        fieldName: "Password",
        fieldValue: "dummy-do-pass",
        isSensitive: false,
      }),
    ]);
  });

  it("handles Windows CRLF line endings, extra spaces, and tabs", () => {
    const input =
      "  Stripe  \r\n\tE-mail :   billing@example.com  \r\n\tPass :\t  sk_test_dummy  \r\n\tURL :  https://dashboard.stripe.com/login \r\n";

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(1);
    const g = result.groups[0]!;
    expect(g.name).toBe("Stripe");
    expect(g.loginUrl).toBe("https://dashboard.stripe.com/login");
    expect(g.fields).toEqual([
      expect.objectContaining({
        fieldName: "Email",
        fieldValue: "billing@example.com",
      }),
      expect.objectContaining({
        fieldName: "Password",
        fieldValue: "sk_test_dummy",
        isSensitive: false,
      }),
    ]);
  });

  it("preserves unknown custom fields without discarding them", () => {
    const input = `Custom Service
Email: team@example.com
Tenant Region: ap-south-1
Webhook Signing Key: whsec_dummy_123
Workspace Slug: fedonix-demo`;

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(1);
    const fields = result.groups[0]!.fields;
    expect(fields.map((f) => f.fieldName)).toEqual([
      "Email",
      "Tenant Region",
      "Webhook Signing Key",
      "Workspace Slug",
    ]);
    expect(fields[2]!.isSensitive).toBe(false);
    expect(fields[1]!.isSensitive).toBe(false);
  });

  it("handles missing email or missing password gracefully", () => {
    const noEmail = parseCredentialPasteText(`Redis Cloud
Host: redis.example.com
Port: 6379
Password: dummy-redis-password`);
    expect(noEmail.groups).toHaveLength(1);
    expect(noEmail.groups[0]!.fields.map((f) => f.fieldName)).toEqual([
      "Host",
      "Port",
      "Password",
    ]);

    const noPassword = parseCredentialPasteText(`Analytics Portal
Email: viewer@example.com
Account ID: acct-12345`);
    expect(noPassword.groups).toHaveLength(1);
    expect(noPassword.groups[0]!.fields.map((f) => f.fieldName)).toEqual([
      "Email",
      "Account ID",
    ]);
  });

  it("preserves passwords containing special characters and colons", () => {
    const input = `Vault Service
Username: root-demo
Password: P@$$w0rd!:;#%^&*()-_=+[]{}|;:'",.<>?/`;

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]!.fields[1]).toMatchObject({
      fieldName: "Password",
      fieldValue: `P@$$w0rd!:;#%^&*()-_=+[]{}|;:'",.<>?/`,
      isSensitive: false,
    });
  });

  it("preserves values and URLs containing colons", () => {
    const input = `Internal Admin
Login URL: https://portal.example.com:8443/auth/login
Access Token: tok:part1:part2:part3
Host: db.example.com:3306`;

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]!.loginUrl).toBe(
      "https://portal.example.com:8443/auth/login",
    );
    expect(result.groups[0]!.fields).toEqual([
      expect.objectContaining({
        fieldName: "Access Token",
        fieldValue: "tok:part1:part2:part3",
        isSensitive: false,
      }),
      expect.objectContaining({
        fieldName: "Host",
        fieldValue: "db.example.com:3306",
        isSensitive: false,
      }),
    ]);
  });

  it("handles ambiguous platform boundaries by preserving text and emitting warnings", () => {
    const input = `Email: solo@example.com
Password: dummy-password
Some unlabelled note line`;

    const result = parseCredentialPasteText(input);
    expect(result.groups).toHaveLength(1);
    const group = result.groups[0]!;
    expect(group.warnings.length).toBeGreaterThan(0);
    expect(group.fields.some((f) => f.fieldName === "Notes")).toBe(true);
    expect(
      group.fields.find((f) => f.fieldName === "Notes")?.fieldValue,
    ).toContain("Some unlabelled note line");
  });

  it("handles empty input and malformed input safely", () => {
    const empty = parseCredentialPasteText("   \r\n\t  ");
    expect(empty.groups).toEqual([]);
    expect(empty.warnings.length).toBeGreaterThan(0);

    const malformed = parseCredentialPasteText("just some random unstructured text");
    expect(malformed.groups).toHaveLength(1);
    expect(malformed.groups[0]!.fields[0]!.fieldValue).toBe(
      "just some random unstructured text",
    );
    expect(malformed.groups[0]!.warnings.length).toBeGreaterThan(0);
  });

  it("produces groups compatible with createSimplifiedCredentialSchema after editing", () => {
    const parsed = parseCredentialPasteText(`Vercel
Email: deploy@example.com
API Token: vercel_dummy_token`);

    const group = parsed.groups[0]!;
    // Simulate user editing the parsed values before saving
    const edited = {
      projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      name: `${group.name} Production`,
      loginUrl: "https://vercel.com/login",
      fields: group.fields.map((f) => ({
        publicId: null,
        fieldName: f.fieldName,
        fieldValue: f.fieldValue,
        isSensitive: f.isSensitive,
        keepExistingSecret: false,
      })),
    };

    const validated = createSimplifiedCredentialSchema.safeParse(edited);
    expect(validated.success).toBe(true);
  });

  it("saves multiple parsed credentials and handles partial failures without losing unsaved groups", async () => {
    const { saveParsedCredentialGroups } = await import(
      "@/lib/credentials/credential-paste-batch"
    );
    const parsed = parseCredentialPasteText(`GitHub
Email: dev1@example.com
Password: dummy-password-1

Cloudflare
Email: dev2@example.com
Password: dummy-password-2`);

    expect(parsed.groups).toHaveLength(2);

    let calls = 0;
    const result = await saveParsedCredentialGroups({
      projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      groups: parsed.groups,
      saveCredential: async (input) => {
        calls += 1;
        if (input.name === "Cloudflare") {
          return { ok: false, error: "Simulated server failure" };
        }
        return {
          ok: true,
          data: {
            credential: {
              publicId: `01MAESP3PPZNZFCXT2RM3NB23${calls}`,
              name: input.name,
              loginUrl: input.loginUrl || null,
              fields: [],
              createdAt: new Date().toISOString(),
            },
          },
        };
      },
    });

    expect(result.savedCredentials).toHaveLength(1);
    expect(result.savedCredentials[0]!.name).toBe("GitHub");
    expect(result.remainingGroups).toHaveLength(1);
    expect(result.remainingGroups[0]!.name).toBe("Cloudflare");
    expect(result.groupErrors[parsed.groups[1]!.id]).toBe(
      "Simulated server failure",
    );
  });

  it("validates every group and prevents saving empty/incomplete fields", async () => {
    const { saveParsedCredentialGroups } = await import(
      "@/lib/credentials/credential-paste-batch"
    );
    const parsed = parseCredentialPasteText(`GitHub
Email: dev@example.com
Password: dummy-password`);

    // Simulate user clearing a field value before saving
    parsed.groups[0]!.fields[1]!.fieldValue = "   ";

    let saveCalled = false;
    const result = await saveParsedCredentialGroups({
      projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      groups: parsed.groups,
      saveCredential: async () => {
        saveCalled = true;
        return { ok: false };
      },
    });

    expect(saveCalled).toBe(false);
    expect(result.savedCredentials).toHaveLength(0);
    expect(result.remainingGroups).toHaveLength(1);
    expect(result.groupErrors[parsed.groups[0]!.id]).toContain("Password");
  });
});
