"use server";

import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { systemSettings, users } from "@/db/schema";
import {
  createUserSchema,
  openingBalanceSchema,
  parseInrToPaise,
  updateUserRoleSchema,
  updateUserStatusSchema,
} from "@/lib/validators/auth";
import { AUDIT_ACTIONS, writeAuditLog } from "@/server/audit";
import { AuthError, requireSuperAdmin } from "@/server/auth/guards";
import { hashPassword } from "@/server/auth/password";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import { revokeAllUserSessions } from "@/server/auth/session";
import { SETTING_KEYS } from "@/server/bootstrap";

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
): Promise<ActionResponse<{ publicId: string; username: string }>> {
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

    await db.transaction(async (tx) => {
      await tx.insert(users).values({
        publicId,
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        passwordHash,
        role: parsed.data.role,
        isActive: true,
      });

      await writeAuditLog(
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

    revalidatePath("/settings");
    revalidatePath("/audit");

    return {
      ok: true,
      message: `Account "${parsed.data.username}" created.`,
      data: { publicId, username: parsed.data.username },
    };
  } catch (error) {
    return handleActionError<{ publicId: string; username: string }>(error);
  }
}

export async function toggleUserActiveAction(
  input: unknown,
): Promise<ActionResponse> {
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
        error: "You cannot deactivate your own active Super Admin account.",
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
          error: "Cannot deactivate the sole active Super Admin account.",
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

      await writeAuditLog(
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

    revalidatePath("/settings");
    revalidatePath("/audit");

    return {
      ok: true,
      message: parsed.data.isActive
        ? `Account "${target.username}" reactivated.`
        : `Account "${target.username}" deactivated and active sessions revoked.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateUserRoleAction(
  input: unknown,
): Promise<ActionResponse> {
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

      await writeAuditLog(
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

    revalidatePath("/settings");
    revalidatePath("/audit");

    return {
      ok: true,
      message: `Updated role for "${target.username}" to ${parsed.data.role}.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateOpeningBalanceAction(
  input: unknown,
): Promise<ActionResponse> {
  try {
    const actor = await requireSuperAdmin();
    const parsed = openingBalanceSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid opening balance values.",
      };
    }

    const amountPaise = parseInrToPaise(parsed.data.amountInr);
    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const settingValue = {
      amountPaise,
      currency: "INR",
      effectiveDate: parsed.data.effectiveDate,
      description: parsed.data.description,
      countsAsRevenue: false,
      countsAsProjectIncome: false,
    };

    await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: systemSettings.id })
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, SETTING_KEYS.COMPANY_OPENING_BALANCE))
        .limit(1);

      if (existing[0]) {
        await tx
          .update(systemSettings)
          .set({
            settingValueJson: settingValue,
            updatedByUserId: actor.id,
          })
          .where(eq(systemSettings.id, existing[0].id));
      } else {
        await tx.insert(systemSettings).values({
          publicId: ulid(),
          settingKey: SETTING_KEYS.COMPANY_OPENING_BALANCE,
          settingValueJson: settingValue,
          description:
            "Opening company cash balance baseline. Excluded from revenue and project income.",
          updatedByUserId: actor.id,
        });
      }

      await writeAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.SYSTEM_SETTING_UPDATED,
          entityType: "SYSTEM_SETTING",
          entityId: SETTING_KEYS.COMPANY_OPENING_BALANCE,
          metadata: settingValue,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/settings");
    revalidatePath("/");
    revalidatePath("/audit");

    return {
      ok: true,
      message: "Company opening cash balance baseline updated.",
    };
  } catch (error) {
    return handleActionError(error);
  }
}
