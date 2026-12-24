export interface HandoverFieldItem {
  fieldName: string;
  value: string;
  isSensitive: boolean;
}

export interface HandoverCredentialItem {
  name: string;
  loginUrl: string | null;
  fields: HandoverFieldItem[];
}

export interface HandoverNoteInput {
  projectName: string;
  description: string | null;
  websiteUrl: string | null;
  customFields: Array<{ fieldName: string; fieldValue: string }>;
  credentials: HandoverCredentialItem[];
  includeSensitiveConfirmed: boolean;
}

/**
 * Formats a clean handover message. Sensitive fields are excluded unless
 * `includeSensitiveConfirmed` is explicitly true.
 */
export function buildHandoverNoteText(input: HandoverNoteInput): string {
  const lines: string[] = [];
  lines.push(`*Project Handover: ${input.projectName}*`);

  if (input.description) {
    lines.push("", input.description);
  }

  if (input.websiteUrl) {
    lines.push("", `Website: ${input.websiteUrl}`);
  }

  if (input.customFields.length > 0) {
    lines.push("", "*Project Details:*");
    for (const f of input.customFields) {
      lines.push(`- ${f.fieldName}: ${f.fieldValue}`);
    }
  }

  if (input.credentials.length > 0) {
    lines.push("", "*Credentials:*");
    for (const cred of input.credentials) {
      lines.push(`\n• *${cred.name}*`);
      if (cred.loginUrl) {
        lines.push(`  Login URL: ${cred.loginUrl}`);
      }
      for (const field of cred.fields) {
        if (field.isSensitive && !input.includeSensitiveConfirmed) {
          continue;
        }
        lines.push(`  ${field.fieldName}: ${field.value}`);
      }
    }
  }

  return lines.join("\n").trim();
}

/**
 * Builds a properly URL-encoded WhatsApp share URL (`https://wa.me/?text=...`)
 * without persisting any recipient phone number.
 */
export function buildWhatsappShareUrl(messageText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(messageText)}`;
}
