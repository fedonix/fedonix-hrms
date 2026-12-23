"use server";

import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { users, type SimplifiedUserRole } from "@/db/schema/simplified";
import {
  createUserSchema,
  resetUserPasswordSchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
} from "@/lib/validators/auth";
import { AUDIT_ACTIONS, writeSimplifiedAuditLog } from "@/server/audit";
import { AuthError, requireSuperAdmin } from "@/server/auth/guards";
import { hashPassword } from "@/server/auth/password";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import { revokeAllUserSessions } from "@/server/auth/session";
import type { ManagedUserDto } from "@/server/queries/users";

export interface ActionResponse<T = undefined> {
  ok: boolean;
  message?: string;
  error?: string;
  data?: T;
}

function handleActionError<T = undefined>(error: unknown): ActionResponse<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  const err = error as { code?: string };
  if (err.code === "ER_DUP_ENTRY") {
    return { ok: false, error: "A user with that username already exists." };
  }
  return { ok: false, error: "Action could not be completed. Please try again." };
}

export async function createUserAccountAction(
  input: unknown,
): Promise<ActionResponse<{ user: ManagedUserDto }>> {
  try {
    const actor = await requireSuperAdmin();
    const parsed = createUserSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid user details.",
      };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();
    const passwordHash = await hashPassword(parsed.data.password);
    const publicId = ulid();
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx.insert(users).values({
        publicId,
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        passwordHash,
        role: parsed.data.role,
        isActive: true,
      });

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.USER_CREATED,
          entityType: "USER",
          entityId: publicId,
          metadata: {
            username: parsed.data.username,
            displayName: parsed.data.displayName,
            role: parsed.data.role,
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/users");

    return {
      ok: true,
      message: `Account "${parsed.data.username}" created.`,
      data: {
        user: {
          publicId,
          username: parsed.data.username,
          displayName: parsed.data.displayName,
          role: parsed.data.role as SimplifiedUserRole,
          isActive: true,
          lastLoginAt: null,
          createdAt: now.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleActionError<{ user: ManagedUserDto }>(error);
  }
}

export async function toggleUserActiveAction(
  input: unknown,
): Promise<ActionResponse<{ isActive: boolean }>> {
  try {
    const actor = await requireSuperAdmin();
    const parsed = updateUserStatusSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Invalid request." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const targetRows = await db
      .select({
        id: users.id,
        publicId: users.publicId,
        username: users.username,
        role: users.role,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.publicId, parsed.data.userPublicId))
      .limit(1);

    const target = targetRows[0];
    if (!target) {
      return { ok: false, error: "User account not found." };
    }

    if (target.id === actor.id && !parsed.data.isActive) {
      return {
        ok: false,
        error: "You cannot disable your own active Super Admin account.",
      };
    }

    if (target.role === "SUPER_ADMIN" && !parsed.data.isActive) {
      const activeAdmins = await db
        .select({ total: count() })
        .from(users)
        .where(and(eq(users.role, "SUPER_ADMIN"), eq(users.isActive, true)));
      if (Number(activeAdmins[0]?.total ?? 0) <= 1) {
        return {
          ok: false,
          error: "Cannot disable the last active Super Admin account.",
        };
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          isActive: parsed.data.isActive,
          deactivatedAt: parsed.data.isActive ? null : new Date(),
        })
        .where(eq(users.id, target.id));

      if (!parsed.data.isActive) {
        await revokeAllUserSessions(target.id, tx);
      }

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: parsed.data.isActive
            ? AUDIT_ACTIONS.USER_REACTIVATED
            : AUDIT_ACTIONS.USER_DEACTIVATED,
          entityType: "USER",
          entityId: target.publicId,
          metadata: {
            targetUsername: target.username,
            isActive: parsed.data.isActive,
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/users");

    return {
      ok: true,
      message: parsed.data.isActive
        ? `Account "${target.username}" enabled.`
        : `Account "${target.username}" disabled and active sessions revoked.`,
      data: { isActive: parsed.data.isActive },
    };
  } catch (error) {
    return handleActionError<{ isActive: boolean }>(error);
  }
}

export async function resetUserPasswordAction(
  input: unknown,
): Promise<ActionResponse> {
  try {
    const actor = await requireSuperAdmin();
    const parsed = resetUserPasswordSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error:
          parsed.error.issues[0]?.message ?? "Invalid password reset request.",
      };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const targetRows = await db
      .select({
        id: users.id,
        publicId: users.publicId,
        username: users.username,
      })
      .from(users)
      .where(eq(users.publicId, parsed.data.userPublicId))
      .limit(1);

    const target = targetRows[0];
    if (!target) {
      return { ok: false, error: "User account not found." };
    }

    const newHash = await hashPassword(parsed.data.password);

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: newHash })
        .where(eq(users.id, target.id));

      await revokeAllUserSessions(target.id, tx);

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.USER_PASSWORD_CHANGED,
          entityType: "USER",
          entityId: target.publicId,
          metadata: {
            targetUsername: target.username,
            sessionsRevoked: true,
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/users");

    return {
      ok: true,
      message: `Password reset for "${target.username}". Existing sessions have been revoked.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateUserRoleAction(
  input: unknown,
): Promise<ActionResponse<{ role: SimplifiedUserRole }>> {
  try {
    const actor = await requireSuperAdmin();
    const parsed = updateUserRoleSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Invalid role update request." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const targetRows = await db
      .select({
        id: users.id,
        publicId: users.publicId,
        username: users.username,
        role: users.role,
      })
      .from(users)
      .where(eq(users.publicId, parsed.data.userPublicId))
      .limit(1);

    const target = targetRows[0];
    if (!target) {
      return { ok: false, error: "User account not found." };
    }

    if (target.role === "SUPER_ADMIN" && parsed.data.role !== "SUPER_ADMIN") {
      if (target.id === actor.id) {
        return {
          ok: false,
          error: "You cannot demote your own active Super Admin account.",
        };
      }
      const activeAdmins = await db
        .select({ total: count() })
        .from(users)
        .where(and(eq(users.role, "SUPER_ADMIN"), eq(users.isActive, true)));
      if (Number(activeAdmins[0]?.total ?? 0) <= 1) {
        return {
          ok: false,
          error: "Cannot demote the sole active Super Admin account.",
        };
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ role: parsed.data.role })
        .where(eq(users.id, target.id));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.USER_ROLE_CHANGED,
          entityType: "USER",
          entityId: target.publicId,
          metadata: {
            targetUsername: target.username,
            previousRole: target.role,
            newRole: parsed.data.role,
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/users");

    return {
      ok: true,
      message: `Updated role for "${target.username}" to ${parsed.data.role}.`,
      data: { role: parsed.data.role },
    };
  } catch (error) {
    return handleActionError<{ role: SimplifiedUserRole }>(error);
  }
}

export async function updateOpeningBalanceAction(
  ..._args: unknown[]
): Promise<ActionResponse> {
  void _args;
  try {
    await requireSuperAdmin();
    return {
      ok: false,
      error: "Opening balance settings are retired in the simplified architecture.",
    };
  } catch (error) {
    return handleActionError(error);
  }
}
