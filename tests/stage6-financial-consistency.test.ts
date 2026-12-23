import "@/db/load-env";
import { eq, inArray, sql } from "drizzle-orm";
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
  calculateSimplifiedProjectFinance,
} from "@/lib/money-simplified";

const runDevDbTests = process.env.RUN_STAGE6_DEV_DB_TESTS === "1";

describe("Stage 6 — Financial Consistency Audit (Unit)", () => {
  it("matches exact Stage 6 reference scenario in integer paise", () => {
    // Project A: Contract ₹100,000, Received ₹60,000, Expenses ₹20,000 + Commission ₹5,000
    const projA = calculateSimplifiedProjectFinance({
      contractAmountPaise: 100_000_00,
      paymentAmountsPaise: [60_000_00],
      expenses: [
        { amountPaise: 20_000_00, category: "Domain / Hosting" },
        { amountPaise: 5_000_00, category: "Commission" },
      ],
    });
    expect(projA.pendingPaise).toBe(40_000_00);
    expect(projA.totalExpensesPaise).toBe(25_000_00);
    expect(projA.commissionExpensesPaise).toBe(5_000_00);
    expect(projA.profitPaise).toBe(75_000_00);
    expect(projA.availableCashPaise).toBe(35_000_00);

    // Project B: Contract ₹50,000, Received ₹30,000, Expenses ₹10,000
    const projB = calculateSimplifiedProjectFinance({
      contractAmountPaise: 50_000_00,
      paymentAmountsPaise: [30_000_00],
      expenses: [{ amountPaise: 10_000_00, category: "Software / API" }],
    });
    expect(projB.pendingPaise).toBe(20_000_00);
    expect(projB.totalExpensesPaise).toBe(10_000_00);
    expect(projB.profitPaise).toBe(40_000_00);
    expect(projB.availableCashPaise).toBe(20_000_00);

    // Company Totals: Contract ₹150k, Receipts ₹90k, Pending ₹60k,
    // Project Expenses ₹35k, Company Expenses ₹20k (Salary ₹15k + Rent ₹5k),
    // Net Cash Movement ₹35k
    const company = calculateCompanyFinanceSummary({
      projectIncomePaise: projA.receivedPaise + projB.receivedPaise,
      projectExpensesPaise: projA.totalExpensesPaise + projB.totalExpensesPaise,
      companyExpensesPaise: 15_000_00 + 5_000_00,
      salariesPaidPaise: 15_000_00,
    });

    expect(projA.contractAmountPaise + projB.contractAmountPaise).toBe(150_000_00);
    expect(projA.pendingPaise + projB.pendingPaise).toBe(60_000_00);
    expect(company.projectIncomePaise).toBe(90_000_00);
    expect(company.projectExpensesPaise).toBe(35_000_00);
    expect(company.companyExpensesPaise).toBe(20_000_00);
    expect(company.salariesPaidPaise).toBe(15_000_00);
    expect(company.companyNetCashMovementPaise).toBe(35_000_00);
  });
});

describe.skipIf(!runDevDbTests)(
  "Stage 6 — Financial Consistency Audit (fedonix_hrms_dev)",
  () => {
    const projectIds: number[] = [];
    const companyExpenseIds: number[] = [];

    beforeAll(async () => {
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
      if (String(rows[0]?.db ?? "") !== "fedonix_hrms_dev") {
        throw new Error("SAFETY ABORT: Must run only on fedonix_hrms_dev.");
      }
    });

    afterAll(async () => {
      const db = drizzle(getPool());
      if (companyExpenseIds.length > 0) {
        await db
          .delete(companyExpenses)
          .where(inArray(companyExpenses.id, companyExpenseIds));
      }
      if (projectIds.length > 0) {
        await db.delete(projects).where(inArray(projects.id, projectIds));
      }
      await closeDbPool();
    });

    it("verifies exact Stage 6 reference scenario persisted and aggregated in TiDB", async () => {
      const db = drizzle(getPool());
      const pAPub = ulid();
      const pBPub = ulid();

      await db.insert(projects).values([
        {
          publicId: pAPub,
          name: "Stage6 Audit Project A",
          status: "ACTIVE",
          contractAmountPaise: 100_000_00,
        },
        {
          publicId: pBPub,
          name: "Stage6 Audit Project B",
          status: "ACTIVE",
          contractAmountPaise: 50_000_00,
        },
      ]);

      const projRows = await db
        .select({ id: projects.id, publicId: projects.publicId })
        .from(projects)
        .where(inArray(projects.publicId, [pAPub, pBPub]));
      const pAId = projRows.find((r) => r.publicId === pAPub)!.id;
      const pBId = projRows.find((r) => r.publicId === pBPub)!.id;
      projectIds.push(pAId, pBId);

      await db.insert(projectPayments).values([
        {
          publicId: ulid(),
          projectId: pAId,
          amountPaise: 60_000_00,
          paymentDate: "2026-12-10",
        },
        {
          publicId: ulid(),
          projectId: pBId,
          amountPaise: 30_000_00,
          paymentDate: "2026-12-12",
        },
      ]);

      await db.insert(projectExpenses).values([
        {
          publicId: ulid(),
          projectId: pAId,
          category: "Domain / Hosting",
          amountPaise: 20_000_00,
          expenseDate: "2026-12-11",
          description: "Infra",
        },
        {
          publicId: ulid(),
          projectId: pAId,
          category: "Commission",
          amountPaise: 5_000_00,
          expenseDate: "2026-12-11",
          description: "Referral",
        },
        {
          publicId: ulid(),
          projectId: pBId,
          category: "Software / API",
          amountPaise: 10_000_00,
          expenseDate: "2026-12-13",
          description: "API",
        },
      ]);

      const cats = await db
        .select({ id: companyExpenseCategories.id, name: companyExpenseCategories.name })
        .from(companyExpenseCategories);
      const salaryCatId = cats.find((c) => c.name === "Salary")!.id;
      const rentCatId = cats.find((c) => c.name === "Office rent")!.id;

      const [ce1] = await db.insert(companyExpenses).values({
        publicId: ulid(),
        categoryId: salaryCatId,
        amountPaise: 15_000_00,
        expenseDate: "2026-12-15",
        description: "Salary",
        employeeName: "Test Member",
        salaryMonth: "2026-12",
      });
      const [ce2] = await db.insert(companyExpenses).values({
        publicId: ulid(),
        categoryId: rentCatId,
        amountPaise: 5_000_00,
        expenseDate: "2026-12-15",
        description: "Rent",
      });
      companyExpenseIds.push(Number(ce1.insertId), Number(ce2.insertId));

      const [ppSum] = await db
        .select({ total: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)` })
        .from(projectPayments)
        .where(inArray(projectPayments.projectId, projectIds));

      const [peSum] = await db
        .select({ total: sql<string>`COALESCE(SUM(${projectExpenses.amountPaise}), 0)` })
        .from(projectExpenses)
        .where(inArray(projectExpenses.projectId, projectIds));

      const [ceSum] = await db
        .select({ total: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)` })
        .from(companyExpenses)
        .where(inArray(companyExpenses.id, companyExpenseIds));

      const summary = calculateCompanyFinanceSummary({
        projectIncomePaise: BigInt(ppSum?.total ?? "0"),
        projectExpensesPaise: BigInt(peSum?.total ?? "0"),
        companyExpensesPaise: BigInt(ceSum?.total ?? "0"),
        salariesPaidPaise: 15_000_00n,
      });

      expect(summary.projectIncomePaise).toBe(90_000_00);
      expect(summary.projectExpensesPaise).toBe(35_000_00);
      expect(summary.companyExpensesPaise).toBe(20_000_00);
      expect(summary.companyNetCashMovementPaise).toBe(35_000_00);
    });
  },
);
