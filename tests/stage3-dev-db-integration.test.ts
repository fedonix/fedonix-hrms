import "@/db/load-env";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import type { RowDataPacket } from "mysql2";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getPool } from "@/db";
import {
  projectCustomFields,
  projectExpenses,
  projectPayments,
  projects,
} from "@/db/schema/simplified";
import { calculateSimplifiedProjectFinance } from "@/lib/money-simplified";

const runDevDbTests = process.env.RUN_STAGE3_DEV_DB_TESTS === "1";

describe.skipIf(!runDevDbTests)(
  "Stage 3 — Development DB Integration (fedonix_hrms_dev only)",
  () => {
    const projectIds: number[] = [];

    beforeAll(async () => {
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
      const currentDb = String(rows[0]?.db ?? "");
      if (currentDb !== "fedonix_hrms_dev") {
        throw new Error(
          `SAFETY ABORT: Stage 3 dev DB tests must only run on 'fedonix_hrms_dev', got '${currentDb}'.`,
        );
      }
    });

    afterAll(async () => {
      if (projectIds.length > 0) {
        const db = drizzle(getPool());
        await db.delete(projects).where(inArray(projects.id, projectIds));
      }
      await closeDbPool();
    });

    it("supports project CRUD, custom fields, payments, commission expenses, duplicate protection, and project isolation", async () => {
      const db = drizzle(getPool());

      const p1PublicId = ulid();
      const p2PublicId = ulid();

      await db.insert(projects).values([
        {
          publicId: p1PublicId,
          name: "Stage 3 Alpha Project",
          status: "ACTIVE",
          contractAmountPaise: 100_000_00,
        },
        {
          publicId: p2PublicId,
          name: "Stage 3 Beta Project",
          status: "PLANNING",
          contractAmountPaise: 50_000_00,
        },
      ]);

      const inserted = await db
        .select({ id: projects.id, publicId: projects.publicId })
        .from(projects)
        .where(inArray(projects.publicId, [p1PublicId, p2PublicId]));

      const p1Id = inserted.find((r) => r.publicId === p1PublicId)!.id;
      const p2Id = inserted.find((r) => r.publicId === p2PublicId)!.id;
      projectIds.push(p1Id, p2Id);

      // Update status on Project 1
      await db
        .update(projects)
        .set({ status: "COMPLETED", completionDate: "2026-12-23" })
        .where(eq(projects.id, p1Id));

      // Custom field CRUD on Project 1
      const cfPublicId = ulid();
      await db.insert(projectCustomFields).values({
        publicId: cfPublicId,
        projectId: p1Id,
        fieldName: "Technology",
        fieldValue: "Next.js",
      });
      await db
        .update(projectCustomFields)
        .set({ fieldValue: "Next.js 16" })
        .where(eq(projectCustomFields.publicId, cfPublicId));

      // Payment with idempotency key on Project 1
      const idemKey = `pay-${Date.now()}`;
      await db.insert(projectPayments).values({
        publicId: ulid(),
        projectId: p1Id,
        amountPaise: 60_000_00,
        paymentDate: "2026-12-20",
        idempotencyKey: idemKey,
      });

      // Duplicate submission with same (project_id, idempotency_key) must fail at DB constraint
      await expect(
        db.insert(projectPayments).values({
          publicId: ulid(),
          projectId: p1Id,
          amountPaise: 60_000_00,
          paymentDate: "2026-12-20",
          idempotencyKey: idemKey,
        }),
      ).rejects.toThrow();

      // Commission & regular expense on Project 1
      await db.insert(projectExpenses).values([
        {
          publicId: ulid(),
          projectId: p1Id,
          category: "Commission",
          amountPaise: 10_000_00,
          expenseDate: "2026-12-21",
          description: "Partner referral commission",
          recipient: "Partner A",
          notes: "10% agreed",
        },
        {
          publicId: ulid(),
          projectId: p1Id,
          category: "Domain / Hosting",
          amountPaise: 2_500_00,
          expenseDate: "2026-12-21",
          description: "Vercel Pro",
        },
      ]);

      // Verify Project 2 remains completely isolated
      const p2Payments = await db
        .select()
        .from(projectPayments)
        .where(eq(projectPayments.projectId, p2Id));
      const p2Expenses = await db
        .select()
        .from(projectExpenses)
        .where(eq(projectExpenses.projectId, p2Id));
      const p2Fields = await db
        .select()
        .from(projectCustomFields)
        .where(eq(projectCustomFields.projectId, p2Id));

      expect(p2Payments).toHaveLength(0);
      expect(p2Expenses).toHaveLength(0);
      expect(p2Fields).toHaveLength(0);

      // Verify Project 1 calculations
      const p1Payments = await db
        .select()
        .from(projectPayments)
        .where(eq(projectPayments.projectId, p1Id));
      const p1Expenses = await db
        .select()
        .from(projectExpenses)
        .where(eq(projectExpenses.projectId, p1Id));

      const summary = calculateSimplifiedProjectFinance({
        contractAmountPaise: 100_000_00,
        paymentAmountsPaise: p1Payments.map((p) => p.amountPaise),
        expenses: p1Expenses.map((e) => ({
          amountPaise: e.amountPaise,
          category: e.category,
        })),
      });

      expect(summary.receivedPaise).toBe(60_000_00);
      expect(summary.pendingPaise).toBe(40_000_00);
      expect(summary.totalExpensesPaise).toBe(12_500_00);
      expect(summary.commissionExpensesPaise).toBe(10_000_00);
      expect(summary.profitPaise).toBe(87_500_00);
      expect(summary.availableCashPaise).toBe(47_500_00);
    });
  },
);
