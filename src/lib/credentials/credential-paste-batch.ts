import type { ParsedCredentialGroup } from "@/lib/credentials/credential-paste-parser";
import type { SimplifiedCredentialDto } from "@/server/queries/simplified-credentials";

export interface SaveCredentialInput {
  projectPublicId: string;
  name: string;
  loginUrl: string;
  fields: Array<{
    publicId: null;
    fieldName: string;
    fieldValue: string;
    isSensitive: boolean;
    keepExistingSecret: false;
  }>;
}

export type SaveCredentialFn = (
  input: SaveCredentialInput,
) => Promise<{
  ok: boolean;
  error?: string;
  data?: { credential: SimplifiedCredentialDto };
}>;

export interface BatchSaveResult {
  savedCredentials: SimplifiedCredentialDto[];
  remainingGroups: ParsedCredentialGroup[];
  groupErrors: Record<string, string>;
}

/**
 * Saves parsed credential groups sequentially using the provided server action.
 * Any group that fails validation or persistence remains in `remainingGroups`
 * with its error recorded in `groupErrors` so nothing is silently lost.
 */
export async function saveParsedCredentialGroups(params: {
  projectPublicId: string;
  groups: ParsedCredentialGroup[];
  saveCredential: SaveCredentialFn;
}): Promise<BatchSaveResult> {
  const savedCredentials: SimplifiedCredentialDto[] = [];
  const remainingGroups: ParsedCredentialGroup[] = [];
  const groupErrors: Record<string, string> = {};

  for (const group of params.groups) {
    const trimmedName = group.name.trim();
    if (!trimmedName) {
      remainingGroups.push(group);
      groupErrors[group.id] = "Credential name is required.";
      continue;
    }

    const validFields = group.fields.filter(
      (f) => f.fieldName.trim().length > 0 || f.fieldValue.trim().length > 0,
    );
    if (validFields.length === 0) {
      remainingGroups.push(group);
      groupErrors[group.id] = "Add at least one credential field.";
      continue;
    }

    const missingField = validFields.find(
      (f) => !f.fieldName.trim() || !f.fieldValue.trim(),
    );
    if (missingField) {
      remainingGroups.push(group);
      groupErrors[group.id] = !missingField.fieldName.trim()
        ? "Every field must have a field name."
        : `Value for "${missingField.fieldName}" is required.`;
      continue;
    }

    const res = await params.saveCredential({
      projectPublicId: params.projectPublicId,
      name: trimmedName,
      loginUrl: group.loginUrl.trim(),
      fields: validFields.map((f) => ({
        publicId: null,
        fieldName: f.fieldName.trim(),
        fieldValue: f.fieldValue,
        isSensitive: f.isSensitive,
        keepExistingSecret: false,
      })),
    });

    if (!res.ok || !res.data?.credential) {
      remainingGroups.push(group);
      groupErrors[group.id] = res.error ?? "Could not save credential.";
      continue;
    }

    savedCredentials.push(res.data.credential);
  }

  return {
    savedCredentials,
    remainingGroups,
    groupErrors,
  };
}
