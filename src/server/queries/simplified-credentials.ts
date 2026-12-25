import { asc, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db";
import {
  credentialFields,
  credentials,
  projects,
} from "@/db/schema/simplified";
import { isDatabaseConfigured } from "@/lib/env";
import { requireMemberAccess } from "@/server/auth/guards";

export const MASKED_SECRET_VALUE = "••••••••••••";

export interface SimplifiedCredentialFieldDto {
  publicId: string;
  fieldName: string;
  isSensitive: boolean;
  plainValue: string | null;
  maskedDisplay: string | null;
  sortOrder: number;
}

export interface SimplifiedCredentialDto {
  publicId: string;
  name: string;
  loginUrl: string | null;
  fields: SimplifiedCredentialFieldDto[];
  createdAt: string;
}

export interface CredentialDirectoryItemDto extends SimplifiedCredentialDto {
  projectPublicId: string;
  projectName: string;
}

export interface ProjectCredentialsGroupDto {
  projectPublicId: string;
  projectName: string;
  projectStatus: string;
  credentials: SimplifiedCredentialDto[];
}

/**
 * Loads masked credentials for a project.
 * NEVER selects encryptedValue, iv, authTag, or decrypted secrets.
 */
export async function loadMaskedCredentialsForProject(
  projectId: number,
): Promise<SimplifiedCredentialDto[]> {
  if (!isDatabaseConfigured()) return [];
  const db = getDb();

  const credRows = await db
    .select({
      id: credentials.id,
      publicId: credentials.publicId,
      name: credentials.name,
      loginUrl: credentials.loginUrl,
      createdAt: credentials.createdAt,
    })
    .from(credentials)
    .where(eq(credentials.projectId, projectId))
    .orderBy(desc(credentials.createdAt), desc(credentials.id));

  if (credRows.length === 0) return [];

  const credIds = credRows.map((c) => c.id);
  const fieldRows = await db
    .select({
      credentialId: credentialFields.credentialId,
      publicId: credentialFields.publicId,
      fieldName: credentialFields.fieldName,
      isSensitive: credentialFields.isSensitive,
      plainValue: credentialFields.plainValue,
      sortOrder: credentialFields.sortOrder,
    })
    .from(credentialFields)
    .where(inArray(credentialFields.credentialId, credIds))
    .orderBy(asc(credentialFields.sortOrder), asc(credentialFields.id));

  const fieldsByCred = new Map<number, SimplifiedCredentialFieldDto[]>();
  for (const f of fieldRows) {
    const arr = fieldsByCred.get(f.credentialId) ?? [];
    arr.push({
      publicId: f.publicId,
      fieldName: f.fieldName,
      isSensitive: f.isSensitive,
      plainValue: f.isSensitive ? null : f.plainValue,
      maskedDisplay: f.isSensitive ? MASKED_SECRET_VALUE : null,
      sortOrder: f.sortOrder,
    });
    fieldsByCred.set(f.credentialId, arr);
  }

  return credRows.map((c) => ({
    publicId: c.publicId,
    name: c.name,
    loginUrl: c.loginUrl,
    fields: fieldsByCred.get(c.id) ?? [],
    createdAt: c.createdAt.toISOString(),
  }));
}

export async function listAllSimplifiedCredentials(): Promise<
  CredentialDirectoryItemDto[]
> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];
  const db = getDb();

  const credRows = await db
    .select({
      id: credentials.id,
      publicId: credentials.publicId,
      name: credentials.name,
      loginUrl: credentials.loginUrl,
      createdAt: credentials.createdAt,
      projectPublicId: projects.publicId,
      projectName: projects.name,
    })
    .from(credentials)
    .innerJoin(projects, eq(credentials.projectId, projects.id))
    .orderBy(desc(credentials.createdAt), desc(credentials.id));

  if (credRows.length === 0) return [];

  const credIds = credRows.map((c) => c.id);
  const fieldRows = await db
    .select({
      credentialId: credentialFields.credentialId,
      publicId: credentialFields.publicId,
      fieldName: credentialFields.fieldName,
      isSensitive: credentialFields.isSensitive,
      plainValue: credentialFields.plainValue,
      sortOrder: credentialFields.sortOrder,
    })
    .from(credentialFields)
    .where(inArray(credentialFields.credentialId, credIds))
    .orderBy(asc(credentialFields.sortOrder), asc(credentialFields.id));

  const fieldsByCred = new Map<number, SimplifiedCredentialFieldDto[]>();
  for (const f of fieldRows) {
    const arr = fieldsByCred.get(f.credentialId) ?? [];
    arr.push({
      publicId: f.publicId,
      fieldName: f.fieldName,
      isSensitive: f.isSensitive,
      plainValue: f.isSensitive ? null : f.plainValue,
      maskedDisplay: f.isSensitive ? MASKED_SECRET_VALUE : null,
      sortOrder: f.sortOrder,
    });
    fieldsByCred.set(f.credentialId, arr);
  }

  return credRows.map((c) => ({
    publicId: c.publicId,
    name: c.name,
    loginUrl: c.loginUrl,
    projectPublicId: c.projectPublicId,
    projectName: c.projectName,
    fields: fieldsByCred.get(c.id) ?? [],
    createdAt: c.createdAt.toISOString(),
  }));
}

/**
 * Lists all non-archived projects along with their masked credentials
 * (including new projects that have 0 credentials yet).
 */
export async function listProjectsWithCredentials(): Promise<
  ProjectCredentialsGroupDto[]
> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];
  const db = getDb();

  const projectRows = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      name: projects.name,
      status: projects.status,
    })
    .from(projects)
    .where(ne(projects.status, "ARCHIVED"))
    .orderBy(asc(projects.name), desc(projects.id));

  if (projectRows.length === 0) return [];

  const projectIds = projectRows.map((p) => p.id);
  const credRows = await db
    .select({
      id: credentials.id,
      projectId: credentials.projectId,
      publicId: credentials.publicId,
      name: credentials.name,
      loginUrl: credentials.loginUrl,
      createdAt: credentials.createdAt,
    })
    .from(credentials)
    .where(inArray(credentials.projectId, projectIds))
    .orderBy(desc(credentials.createdAt), desc(credentials.id));

  const fieldsByCred = new Map<number, SimplifiedCredentialFieldDto[]>();
  if (credRows.length > 0) {
    const credIds = credRows.map((c) => c.id);
    const fieldRows = await db
      .select({
        credentialId: credentialFields.credentialId,
        publicId: credentialFields.publicId,
        fieldName: credentialFields.fieldName,
        isSensitive: credentialFields.isSensitive,
        plainValue: credentialFields.plainValue,
        sortOrder: credentialFields.sortOrder,
      })
      .from(credentialFields)
      .where(inArray(credentialFields.credentialId, credIds))
      .orderBy(asc(credentialFields.sortOrder), asc(credentialFields.id));

    for (const f of fieldRows) {
      const arr = fieldsByCred.get(f.credentialId) ?? [];
      arr.push({
        publicId: f.publicId,
        fieldName: f.fieldName,
        isSensitive: f.isSensitive,
        plainValue: f.isSensitive ? null : f.plainValue,
        maskedDisplay: f.isSensitive ? MASKED_SECRET_VALUE : null,
        sortOrder: f.sortOrder,
      });
      fieldsByCred.set(f.credentialId, arr);
    }
  }

  const credsByProject = new Map<number, SimplifiedCredentialDto[]>();
  for (const c of credRows) {
    const arr = credsByProject.get(c.projectId) ?? [];
    arr.push({
      publicId: c.publicId,
      name: c.name,
      loginUrl: c.loginUrl,
      fields: fieldsByCred.get(c.id) ?? [],
      createdAt: c.createdAt.toISOString(),
    });
    credsByProject.set(c.projectId, arr);
  }

  return projectRows.map((p) => ({
    projectPublicId: p.publicId,
    projectName: p.name,
    projectStatus: p.status,
    credentials: credsByProject.get(p.id) ?? [],
  }));
}
