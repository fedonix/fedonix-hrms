import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { users, type SimplifiedUserRole } from "@/db/schema/simplified";
import { isDatabaseConfigured } from "@/lib/env";
import { requireSuperAdmin } from "@/server/auth/guards";

export interface ManagedUserDto {
  publicId: string;
  username: string;
  displayName: string;
  role: SimplifiedUserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

/**
 * Lists all internal accounts for SUPER_ADMIN governance (/users).
 * Never selects passwordHash.
 */
export async function listSimplifiedManagedUsers(): Promise<ManagedUserDto[]> {
  await requireSuperAdmin();
  if (!isDatabaseConfigured()) {
    return [];
  }

  const db = getDb();
  const rows = await db
    .select({
      publicId: users.publicId,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.role), users.username);

  return rows.map((row) => ({
    publicId: row.publicId,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }));
}
