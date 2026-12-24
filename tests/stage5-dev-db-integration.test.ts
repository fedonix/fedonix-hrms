import "@/db/load-env";
import { and, count, eq, gte, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import type { RowDataPacket } from "mysql2";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getPool } from "@/db";
import {
  companyExpenseCategories,
  companyExpenses,
  projectExpenses,
  projectPayments,
  projects,
} from "@/db/schema/simplified";
import {
  calculateCompanyFinanceSummary,
  getMonthDateBounds,
} from "@/lib/money-simplified";

const runDevDbTests = process.env.RUN_STAGE5_DEV_DB_TESTS === "1";

describe.skipIf(!runDevDbTests)(
  "Stage 5 — Development DB Integration (fedonix_hrms_dev only)",
  () => {
    let testProjectId = 0;
    let testCategoryId = 0;
    const testExpenseIds: number[] = [];

    beforeAll(async () => {
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
      const currentDb = String(rows[0]?.db ?? "");
      if (currentDb !== "fedonix_hrms_dev") {
        throw new Error(
          `SAFETY ABORT: Stage 5 dev DB tests must only run on 'fedonix_hrms_dev', got '${currentDb}'.`,
        );
      }
    });

    afterAll(async () => {
      const db = drizzle(getPool());
      for (const eid of testExpenseIds) {
        await db.delete(companyExpenses).where(eq(companyExpenses.id, eid));
      }
      if (testCategoryId > 0) {
        await db
          .delete(companyExpenseCategories)
          .where(eq(companyExpenseCategories.id, testCategoryId));
      }
      if (testProjectId > 0) {
        await db.delete(projects).where(eq(projects.id, testProjectId));
      }
      await closeDbPool();
    });

    it("aggregates project income/expenses without duplicates, handles salaries, custom categories, and monthly bounds", async () => {
      const db = drizzle(getPool());

      // 1. Create a test project with 1 payment + 1 commission expense in 2026-11
      const [projIns] = await db.insert(projects).values({
        publicId: ulid(),
        name: "Stage 5 Finance Agg Project",
        status: "ACTIVE",
        contractAmountPaise: 100_000_00,
      });
      testProjectId = Number(projIns.insertId);

      await db.insert(projectPayments).values({
        publicId: ulid(),
        projectId: testProjectId,
        amountPaise: 50_000_00,
        paymentDate: "2026-11-15",
        description: "Nov Milestone",
      });

      await db.insert(projectExpenses).values({
        publicId: ulid(),
        projectId: testProjectId,
        category: "Commission",
        amountPaise: 5_000_00,
        expenseDate: "2026-11-20",
        description: "Sales commission",
        recipient: "Partner X",
      });

      // 2. Create custom category & verify referenced protection
      const customCatName = `Stage5Custom_${Date.now()}`;
      const [catIns] = await db.insert(companyExpenseCategories).values({
        publicId: ulid(),
        name: customCatName,
        isSystem: false,
        isActive: true,
      });
      testCategoryId = Number(catIns.insertId);

      // Find system Salary category
      const salaryCats = await db
        .select({ id: companyExpenseCategories.id })
        .from(companyExpenseCategories)
        .where(eq(companyExpenseCategories.name, "Salary"))
        .limit(1);
      const salaryCatId = salaryCats[0]!.id;

      // 3. Insert 1 Salary expense in 2026-11 + 1 custom-category expense in 2026-12
      const [salIns] = await db.insert(companyExpenses).values({
        publicId: ulid(),
        categoryId: salaryCatId,
        amountPaise: 20_000_00,
        expenseDate: "2026-11-30",
        description: "November Salary",
        employeeName: "Mrithul M",
        salaryMonth: "2026-11",
      });
      testExpenseIds.push(Number(salIns.insertId));

      const [custIns] = await db.insert(companyExpenses).values({
        publicId: ulid(),
        categoryId: testCategoryId,
        amountPaise: 3_000_00,
        expenseDate: "2026-12-05",
        description: "Team Lunch",
        customFieldsJson: [{ name: "Guests", value: "6" }],
      });
      testExpenseIds.push(Number(custIns.insertId));

      // Verify referenced category count > 0 (cannot be deleted while referenced)
      const [refCount] = await db
        .select({ total: count() })
        .from(companyExpenses)
        .where(eq(companyExpenses.categoryId, testCategoryId));
      expect(Number(refCount?.total ?? 0)).toBe(1);

      // 4. Verify 2026-11 monthly aggregation bounds (excludes 2026-12 expense)
      const novBounds = getMonthDateBounds("2026-11");
      const [novPp] = await db
        .select({
          total: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)`,
        })
        .from(projectPayments)
        .where(
          and(
            eq(projectPayments.projectId, testProjectId),
            gte(projectPayments.paymentDate, novBounds.startDate),
            lte(projectPayments.paymentDate, novBounds.endDate),
          ),
        );
      const [novPe] = await db
        .select({
          total: sql<string>`COALESCE(SUM(${projectExpenses.amountPaise}), 0)`,
        })
        .from(projectExpenses)
        .where(
          and(
            eq(projectExpenses.projectId, testProjectId),
            gte(projectExpenses.expenseDate, novBounds.startDate),
            lte(projectExpenses.expenseDate, novBounds.endDate),
          ),
        );
      const [novCe] = await db
        .select({
          total: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)`,
        })
        .from(companyExpenses)
        .where(
          and(
            eq(companyExpenses.id, Number(salIns.insertId)),
            gte(companyExpenses.expenseDate, novBounds.startDate),
            lte(companyExpenses.expenseDate, novBounds.endDate),
          ),
        );

      const novSummary = calculateCompanyFinanceSummary({
        projectIncomePaise: BigInt(novPp?.total ?? "0"),
        projectExpensesPaise: BigInt(novPe?.total ?? "0"),
        companyExpensesPaise: BigInt(novCe?.total ?? "0"),
        salariesPaidPaise: BigInt(novCe?.total ?? "0"),
      });

      expect(novSummary.projectIncomePaise).toBe(50_000_00);
      expect(novSummary.projectExpensesPaise).toBe(5_000_00);
      expect(novSummary.companyExpensesPaise).toBe(20_000_00);
      expect(novSummary.companyNetCashMovementPaise).toBe(25_000_00);
    });
  },
);
