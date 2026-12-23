import "@/db/load-env";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  auditLogs,
  clients,
  codeSequences,
  companyExpenses,
  companyLedgerEntries,
  companyOtherIncomes,
  employees,
  employeeSalaryRevisions,
  financialAccounts,
  financialAttachments,
  projectExpenses,
  projectPayments,
  projects,
  salaryPayments,
  salaryPeriods,
  users,
} from "@/db/schema";
import { DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES } from "@/lib/constants/enums";
import { getCurrentBusinessYear } from "@/lib/dates";
import type { CloudinaryConfig } from "@/lib/env";
import {
  CLIENT_SEQUENCE_KEY,
  COMPANY_EXPENSE_SEQUENCE_KEY,
  COMPANY_INCOME_SEQUENCE_KEY,
  EMPLOYEE_SEQUENCE_KEY,
  getProjectSequenceKey,
  LEDGER_ENTRY_SEQUENCE_KEY,
  PAYMENT_SEQUENCE_KEY,
  PROJECT_EXPENSE_SEQUENCE_KEY,
  SALARY_PAYMENT_SEQUENCE_KEY,
  SALARY_PERIOD_SEQUENCE_KEY,
} from "@/server/codes/sequence";
import { AUDIT_ACTIONS } from "@/server/audit";
import {
  getAttachmentCountsByTransactionIds,
  getAttachmentForFileDelivery,
  listAttachmentsForTransaction,
} from "@/server/queries/attachments";
import {
  deleteReceiptAttachmentService,
  finalizeReceiptAttachmentService,
  signReceiptUploadService,
} from "@/server/services/attachments";
import {
  createClientService,
  type ServiceActor,
} from "@/server/services/clients";
import { createCompanyExpenseService } from "@/server/services/company-expenses";
import { createCompanyOtherIncomeService } from "@/server/services/company-income";
import { syncDefaultAccountsAndHistoricalLedgerService } from "@/server/services/company-ledger";
import {
  createEmployeeService,
  createSalaryRevisionService,
} from "@/server/services/employees";
import {
  createProjectExpenseService,
  createProjectPaymentService,
  voidProjectExpenseService,
} from "@/server/services/finance";
import {
  archiveProjectService,
  createProjectService,
  restoreProjectService,
  updateProjectStatusService,
} from "@/server/services/projects";
import {
  createSalaryPaymentService,
  generateSalaryPeriodsService,
} from "@/server/services/salaries";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

const TEST_CLOUD_CONFIG: CloudinaryConfig = {
  cloudName: "fedonix-tidb-qa",
  apiKey: "112233445566778",
  apiSecret: "tidb-qa-secret-never-logged-987654321",
  folderPrefix: "fedonix-hrms",
  signatureAlgorithm: "sha256",
  maxReceiptFileSizeBytes: DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
};

const TEST_GRANT_SECRET = "tidb-integration-test-grant-secret-32-chars-min";

describe.skipIf(!SHOULD_RUN)(
  "Phase 6 Live TiDB Receipt & Attachment Management Integration",
  () => {
    const testCtx = { ipAddress: "127.0.0.1", userAgent: "vitest-phase6-qa" };
    let superAdmin: ServiceActor;
    let memberA: ServiceActor;
    let memberB: ServiceActor;
    let bankAccountPublicId: string;

    const createdClientPublicIds: string[] = [];
    const createdProjectPublicIds: string[] = [];
    const createdCompanyExpensePublicIds: string[] = [];
    const createdIncomePublicIds: string[] = [];
    const createdEmployeePublicIds: string[] = [];
    const createdAttachmentPublicIds: string[] = [];

    let existingSequenceKeys = new Set<string>();
    let existingSequenceValues = new Map<string, number>();

    beforeAll(async () => {
      const db = getDb();
      const userRows = await db.select().from(users);
      expect(userRows.length).toBeGreaterThanOrEqual(6);

      const toActor = (u: (typeof userRows)[number]): ServiceActor => ({
        id: u.id,
        publicId: u.publicId,
        username: u.username,
        role: u.role,
      });

      const sa = userRows.find((u) => u.role === "SUPER_ADMIN")!;
      const members = userRows.filter((u) => u.role === "MEMBER");
      superAdmin = toActor(sa);
      memberA = toActor(members[0]!);
      memberB = toActor(members[1]!);

      // Snapshot sequence keys before creating any QA rows
      const seqRows = await db.select().from(codeSequences);
      existingSequenceKeys = new Set(seqRows.map((s) => s.sequenceKey));
      existingSequenceValues = new Map(
        seqRows.map((s) => [s.sequenceKey, s.lastValue]),
      );

      await syncDefaultAccountsAndHistoricalLedgerService(superAdmin, testCtx);
      const [bank] = await db
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.isDefaultBank, true))
        .limit(1);
      expect(bank).toBeDefined();
      bankAccountPublicId = bank!.publicId;
    }, 30_000);

    afterAll(async () => {
      const db = getDb();

      // Remove QA attachments
      if (createdAttachmentPublicIds.length > 0) {
        await db
          .delete(financialAttachments)
          .where(
            inArray(financialAttachments.publicId, createdAttachmentPublicIds),
          );
      }

      // Remove QA ledger entries & business entities in FK-safe order
      if (createdEmployeePublicIds.length > 0) {
        const empRows = await db
          .select({ id: employees.id })
          .from(employees)
          .where(inArray(employees.publicId, createdEmployeePublicIds));
        const empIds = empRows.map((e) => e.id);
        if (empIds.length > 0) {
          const spRows = await db
            .select({ id: salaryPayments.id })
            .from(salaryPayments)
            .where(inArray(salaryPayments.employeeId, empIds));
          const spIds = spRows.map((r) => r.id);
          if (spIds.length > 0) {
            await db
              .delete(companyLedgerEntries)
              .where(
                and(
                  eq(companyLedgerEntries.sourceType, "SALARY_PAYMENT"),
                  inArray(companyLedgerEntries.sourceId, spIds),
                ),
              );
          }
          await db
            .delete(salaryPayments)
            .where(inArray(salaryPayments.employeeId, empIds));
          await db
            .delete(salaryPeriods)
            .where(inArray(salaryPeriods.employeeId, empIds));
          await db
            .delete(employeeSalaryRevisions)
            .where(inArray(employeeSalaryRevisions.employeeId, empIds));
          await db.delete(employees).where(inArray(employees.id, empIds));
        }
      }

      if (createdCompanyExpensePublicIds.length > 0) {
        const ceRows = await db
          .select({ id: companyExpenses.id })
          .from(companyExpenses)
          .where(
            inArray(companyExpenses.publicId, createdCompanyExpensePublicIds),
          );
        const ceIds = ceRows.map((r) => r.id);
        if (ceIds.length > 0) {
          await db
            .delete(companyLedgerEntries)
            .where(
              and(
                eq(companyLedgerEntries.sourceType, "COMPANY_EXPENSE"),
                inArray(companyLedgerEntries.sourceId, ceIds),
              ),
            );
          await db
            .delete(companyExpenses)
            .where(inArray(companyExpenses.id, ceIds));
        }
      }

      if (createdIncomePublicIds.length > 0) {
        const incRows = await db
          .select({ id: companyOtherIncomes.id })
          .from(companyOtherIncomes)
          .where(inArray(companyOtherIncomes.publicId, createdIncomePublicIds));
        const incIds = incRows.map((r) => r.id);
        if (incIds.length > 0) {
          await db
            .delete(companyLedgerEntries)
            .where(
              and(
                eq(companyLedgerEntries.sourceType, "OTHER_INCOME"),
                inArray(companyLedgerEntries.sourceId, incIds),
              ),
            );
          await db
            .delete(companyOtherIncomes)
            .where(inArray(companyOtherIncomes.id, incIds));
        }
      }

      if (createdProjectPublicIds.length > 0) {
        const projRows = await db
          .select({ id: projects.id })
          .from(projects)
          .where(inArray(projects.publicId, createdProjectPublicIds));
        const projIds = projRows.map((p) => p.id);
        if (projIds.length > 0) {
          await db
            .delete(companyLedgerEntries)
            .where(inArray(companyLedgerEntries.projectId, projIds));
          await db
            .delete(projectPayments)
            .where(inArray(projectPayments.projectId, projIds));
          await db
            .delete(projectExpenses)
            .where(inArray(projectExpenses.projectId, projIds));
          await db.delete(projects).where(inArray(projects.id, projIds));
        }
      }

      if (createdClientPublicIds.length > 0) {
        await db
          .delete(clients)
          .where(inArray(clients.publicId, createdClientPublicIds));
      }

      // Remove QA audit logs created by this suite
      await db
        .delete(auditLogs)
        .where(eq(auditLogs.userAgent, testCtx.userAgent));

      // Restore code_sequences cleanly
      const qaSeqKeys = [
        CLIENT_SEQUENCE_KEY,
        getProjectSequenceKey(getCurrentBusinessYear()),
        PAYMENT_SEQUENCE_KEY,
        PROJECT_EXPENSE_SEQUENCE_KEY,
        COMPANY_EXPENSE_SEQUENCE_KEY,
        COMPANY_INCOME_SEQUENCE_KEY,
        LEDGER_ENTRY_SEQUENCE_KEY,
        EMPLOYEE_SEQUENCE_KEY,
        SALARY_PERIOD_SEQUENCE_KEY,
        SALARY_PAYMENT_SEQUENCE_KEY,
      ];
      for (const key of qaSeqKeys) {
        if (!existingSequenceKeys.has(key)) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, key));
        } else {
          const prevVal = existingSequenceValues.get(key);
          if (prevVal !== undefined) {
            await db
              .update(codeSequences)
              .set({ lastValue: prevVal })
              .where(eq(codeSequences.sequenceKey, key));
          }
        }
      }

      await closeDbPool();
    }, 30_000);

    async function uploadAttachmentViaService(params: {
      actor: ServiceActor;
      transactionType:
        | "PROJECT_PAYMENT"
        | "PROJECT_EXPENSE"
        | "COMPANY_EXPENSE"
        | "OTHER_INCOME"
        | "SALARY_PAYMENT";
      transactionPublicId: string;
      filename: string;
      mimeType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
      bytes: number;
      failAuditForTest?: boolean;
    }) {
      const signed = await signReceiptUploadService(
        params.actor,
        {
          transactionType: params.transactionType,
          transactionPublicId: params.transactionPublicId,
          originalFilename: params.filename,
          mimeType: params.mimeType,
          fileSizeBytes: params.bytes,
        },
        testCtx,
        {
          cloudinaryConfig: TEST_CLOUD_CONFIG,
          grantSecret: TEST_GRANT_SECRET,
          skipRateLimit: true,
        },
      );

      const ext =
        params.mimeType === "application/pdf"
          ? ""
          : params.mimeType === "image/png"
            ? ".png"
            : params.mimeType === "image/webp"
              ? ".webp"
              : ".jpg";

      const secureUrl = `https://res.cloudinary.com/${TEST_CLOUD_CONFIG.cloudName}/${signed.resourceType}/upload/v1766000001/${signed.publicId}${ext}`;

      const finalized = await finalizeReceiptAttachmentService(
        params.actor,
        {
          uploadGrantToken: signed.uploadGrantToken,
          secureUrl,
          bytes: params.bytes,
          format:
            params.mimeType === "application/pdf"
              ? "pdf"
              : ext.replace(".", ""),
          resourceType: signed.resourceType,
        },
        testCtx,
        {
          cloudinaryConfig: TEST_CLOUD_CONFIG,
          grantSecret: TEST_GRANT_SECRET,
          failAuditForTest: params.failAuditForTest,
        },
      );

      createdAttachmentPublicIds.push(finalized.publicId);
      return { signed, finalized };
    }

    it("supports multi-attachment uploads across all 5 transaction types, strict IDOR checks, archived read-only preservation, void preservation, deletion failure reconciliation, and fail-closed audit rollback", async () => {
      const db = getDb();

      // 1. Create parent records for all 5 transaction types
      const clientRes = await createClientService(
        superAdmin,
        {
          displayName: "Phase 6 QA Client",
          companyName: "Phase 6 QA Pvt Ltd",
          email: "qa-p6@example.com",
          phone: "9876543210",
        },
        testCtx,
      );
      expect(clientRes.ok && clientRes.data).toBeTruthy();
      createdClientPublicIds.push(clientRes.data!.publicId);

      const projectRes = await createProjectService(
        memberA,
        {
          clientPublicId: clientRes.data!.publicId,
          name: "Phase 6 QA Project",
          projectType: "Web Application",
          status: "IN_PROGRESS",
          contractAmountInr: "50000",
        },
        testCtx,
      );
      expect(projectRes.ok && projectRes.data).toBeTruthy();
      createdProjectPublicIds.push(projectRes.data!.publicId);

      const payRes = await createProjectPaymentService(
        memberA,
        {
          projectPublicId: projectRes.data!.publicId,
          paymentType: "ADVANCE",
          amountInr: "10000",
          paymentDate: "2026-12-20",
          paymentMethod: "UPI",
          accountPublicId: bankAccountPublicId,
          description: "QA advance receipt",
        },
        testCtx,
      );
      expect(payRes.ok && payRes.data).toBeTruthy();

      const pExpRes = await createProjectExpenseService(
        memberB,
        {
          projectPublicId: projectRes.data!.publicId,
          category: "Hosting",
          amountInr: "1500",
          expenseDate: "2026-12-20",
          description: "QA cloud server",
          paymentMethod: "UPI",
          accountPublicId: bankAccountPublicId,
        },
        testCtx,
      );
      expect(pExpRes.ok && pExpRes.data).toBeTruthy();

      const cExpRes = await createCompanyExpenseService(
        memberA,
        {
          category: "Internet",
          amountInr: "1200",
          expenseDate: "2026-12-20",
          description: "QA office fiber",
          paymentMethod: "UPI",
          accountPublicId: bankAccountPublicId,
        },
        testCtx,
      );
      expect(cExpRes.ok && cExpRes.data).toBeTruthy();
      createdCompanyExpensePublicIds.push(cExpRes.data!.publicId);

      const incRes = await createCompanyOtherIncomeService(
        memberB,
        {
          incomeType: "VENDOR_REFUND",
          category: "Vendor Refund",
          amountInr: "500",
          receiptDate: "2026-12-20",
          description: "QA hosting credit refund",
          paymentMethod: "BANK_TRANSFER",
          accountPublicId: bankAccountPublicId,
        },
        testCtx,
      );
      expect(incRes.ok && incRes.data).toBeTruthy();
      createdIncomePublicIds.push(incRes.data!.publicId);

      const empRes = await createEmployeeService(
        superAdmin,
        {
          fullName: "Phase 6 QA Staff",
          designation: "Designer",
          joiningDate: "2026-01-01",
          employmentStatus: "ACTIVE",
        },
        testCtx,
      );
      expect(empRes.ok && empRes.data).toBeTruthy();
      createdEmployeePublicIds.push(empRes.data!.publicId);

      const revRes = await createSalaryRevisionService(
        superAdmin,
        {
          employeePublicId: empRes.data!.publicId,
          monthlySalaryInr: "30000",
          effectiveFrom: "2026-01-01",
          revisionReason: "Initial salary",
        },
        testCtx,
      );
      expect(revRes.ok).toBe(true);

      const genRes = await generateSalaryPeriodsService(
        memberA,
        { periodKey: "2026-12" },
        testCtx,
      );
      expect(genRes.ok).toBe(true);

      const [salPeriod] = await db
        .select()
        .from(salaryPeriods)
        .innerJoin(employees, eq(salaryPeriods.employeeId, employees.id))
        .where(
          and(
            eq(employees.publicId, empRes.data!.publicId),
            eq(salaryPeriods.periodKey, "2026-12"),
          ),
        )
        .limit(1);
      expect(salPeriod).toBeDefined();

      const salPayRes = await createSalaryPaymentService(
        memberA,
        {
          employeePublicId: empRes.data!.publicId,
          salaryPeriodPublicId: salPeriod!.salary_periods.publicId,
          periodKey: "2026-12",
          paymentKind: "REGULAR",
          amountInr: "30000",
          paymentDate: "2026-12-22",
          paymentMethod: "BANK_TRANSFER",
          accountPublicId: bankAccountPublicId,
        },
        testCtx,
      );
      expect(salPayRes.ok && salPayRes.data).toBeTruthy();

      // 2. Upload multiple attachments (PDF + PNG + WEBP) to PROJECT_PAYMENT + 1 each to the other 4 types
      const p1 = await uploadAttachmentViaService({
        actor: memberA,
        transactionType: "PROJECT_PAYMENT",
        transactionPublicId: payRes.data!.publicId,
        filename: "invoice-01.pdf",
        mimeType: "application/pdf",
        bytes: 245_000,
      });
      const p2 = await uploadAttachmentViaService({
        actor: memberB,
        transactionType: "PROJECT_PAYMENT",
        transactionPublicId: payRes.data!.publicId,
        filename: "upi-screenshot.png",
        mimeType: "image/png",
        bytes: 120_500,
      });
      const p3 = await uploadAttachmentViaService({
        actor: superAdmin,
        transactionType: "PROJECT_PAYMENT",
        transactionPublicId: payRes.data!.publicId,
        filename: "bank-advice.webp",
        mimeType: "image/webp",
        bytes: 85_000,
      });

      const pe1 = await uploadAttachmentViaService({
        actor: memberA,
        transactionType: "PROJECT_EXPENSE",
        transactionPublicId: pExpRes.data!.publicId,
        filename: "hosting-bill.pdf",
        mimeType: "application/pdf",
        bytes: 99_000,
      });

      const ce1 = await uploadAttachmentViaService({
        actor: memberB,
        transactionType: "COMPANY_EXPENSE",
        transactionPublicId: cExpRes.data!.publicId,
        filename: "fiber-invoice.jpg",
        mimeType: "image/jpeg",
        bytes: 150_000,
      });

      const inc1 = await uploadAttachmentViaService({
        actor: superAdmin,
        transactionType: "OTHER_INCOME",
        transactionPublicId: incRes.data!.publicId,
        filename: "credit-note.pdf",
        mimeType: "application/pdf",
        bytes: 64_000,
      });

      const sp1 = await uploadAttachmentViaService({
        actor: memberA,
        transactionType: "SALARY_PAYMENT",
        transactionPublicId: salPayRes.data!.publicId,
        filename: "neft-slip.png",
        mimeType: "image/png",
        bytes: 180_000,
      });

      // Verify listing & batch counts
      const paymentAttachments = await listAttachmentsForTransaction(
        "PROJECT_PAYMENT",
        payRes.data!.publicId,
      );
      expect(paymentAttachments).not.toBeNull();
      expect(paymentAttachments!.attachments).toHaveLength(3);
      expect(paymentAttachments!.isReadOnly).toBe(false);

      const [payRow] = await db
        .select({ id: projectPayments.id })
        .from(projectPayments)
        .where(eq(projectPayments.publicId, payRes.data!.publicId));
      const countMap = await getAttachmentCountsByTransactionIds(
        "PROJECT_PAYMENT",
        [payRow!.id],
      );
      expect(countMap.get(payRow!.id)).toBe(3);

      // Verify each of the other 4 types returns its attachment
      expect(
        (
          await listAttachmentsForTransaction(
            "COMPANY_EXPENSE",
            cExpRes.data!.publicId,
          )
        )?.attachments.map((a) => a.publicId),
      ).toContain(ce1.finalized.publicId);
      expect(
        (
          await listAttachmentsForTransaction(
            "OTHER_INCOME",
            incRes.data!.publicId,
          )
        )?.attachments.map((a) => a.publicId),
      ).toContain(inc1.finalized.publicId);
      expect(
        (
          await listAttachmentsForTransaction(
            "SALARY_PAYMENT",
            salPayRes.data!.publicId,
          )
        )?.attachments.map((a) => a.publicId),
      ).toContain(sp1.finalized.publicId);

      // 3. Cross-transaction IDOR blocking on view & delete
      const idorDelivery = await getAttachmentForFileDelivery(
        p1.finalized.publicId,
        "PROJECT_EXPENSE",
        pExpRes.data!.publicId,
      );
      expect(idorDelivery).toBeNull();

      await expect(
        deleteReceiptAttachmentService(
          memberA,
          {
            attachmentPublicId: p1.finalized.publicId,
            transactionType: "PROJECT_EXPENSE",
            transactionPublicId: pExpRes.data!.publicId,
            deleteReason: "Attempt cross-tx IDOR delete",
          },
          testCtx,
          {
            destroyAsset: async () => ({ ok: true, result: "ok" }),
          },
        ),
      ).rejects.toMatchObject({ status: 404, code: "ATTACHMENT_NOT_FOUND" });

      // Cross-user grant token theft blocked (403)
      const stolenGrant = await signReceiptUploadService(
        memberA,
        {
          transactionType: "COMPANY_EXPENSE",
          transactionPublicId: cExpRes.data!.publicId,
          originalFilename: "owned-by-a.png",
          mimeType: "image/png",
          fileSizeBytes: 5000,
        },
        testCtx,
        {
          cloudinaryConfig: TEST_CLOUD_CONFIG,
          grantSecret: TEST_GRANT_SECRET,
          skipRateLimit: true,
        },
      );
      await expect(
        finalizeReceiptAttachmentService(
          memberB,
          {
            uploadGrantToken: stolenGrant.uploadGrantToken,
            secureUrl: `https://res.cloudinary.com/${TEST_CLOUD_CONFIG.cloudName}/image/upload/v1/${stolenGrant.publicId}.png`,
            bytes: 5000,
            format: "png",
            resourceType: "image",
          },
          testCtx,
          {
            cloudinaryConfig: TEST_CLOUD_CONFIG,
            grantSecret: TEST_GRANT_SECRET,
          },
        ),
      ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_UPLOAD_GRANT" });

      // 4. Fail-closed audit rollback on finalize
      await expect(
        uploadAttachmentViaService({
          actor: memberA,
          transactionType: "COMPANY_EXPENSE",
          transactionPublicId: cExpRes.data!.publicId,
          filename: "should-rollback.pdf",
          mimeType: "application/pdf",
          bytes: 40_000,
          failAuditForTest: true,
        }),
      ).rejects.toThrow("Simulated transactional audit failure");

      const afterRollbackList = await listAttachmentsForTransaction(
        "COMPANY_EXPENSE",
        cExpRes.data!.publicId,
      );
      expect(afterRollbackList!.attachments).toHaveLength(1);

      // 5. Cloudinary deletion failure -> DELETE_FAILED -> retry reconciliation -> DELETED
      await expect(
        deleteReceiptAttachmentService(
          memberB,
          {
            attachmentPublicId: p3.finalized.publicId,
            transactionType: "PROJECT_PAYMENT",
            transactionPublicId: payRes.data!.publicId,
            deleteReason: "Uploaded wrong screenshot",
          },
          testCtx,
          {
            destroyAsset: async () => ({
              ok: false,
              error: "Simulated Cloudinary 503 outage",
            }),
          },
        ),
      ).rejects.toMatchObject({
        status: 502,
        code: "CLOUDINARY_DELETE_FAILED",
      });

      const [failedRow] = await db
        .select()
        .from(financialAttachments)
        .where(eq(financialAttachments.publicId, p3.finalized.publicId));
      expect(failedRow!.status).toBe("DELETE_FAILED");
      expect(failedRow!.deleteAttempts).toBe(1);
      expect(failedRow!.deleteError).toContain("Simulated Cloudinary 503");

      // File delivery must refuse DELETE_FAILED attachment
      expect(
        await getAttachmentForFileDelivery(
          p3.finalized.publicId,
          "PROJECT_PAYMENT",
          payRes.data!.publicId,
        ),
      ).toBeNull();

      // Retry deletion succeeds and reconciles cleanly
      const reconciled = await deleteReceiptAttachmentService(
        superAdmin,
        {
          attachmentPublicId: p3.finalized.publicId,
          transactionType: "PROJECT_PAYMENT",
          transactionPublicId: payRes.data!.publicId,
          deleteReason: "Retry storage cleanup",
        },
        testCtx,
        {
          destroyAsset: async () => ({ ok: true, result: "ok" }),
        },
      );
      expect(reconciled).toEqual({
        publicId: p3.finalized.publicId,
        status: "DELETED",
        alreadyDeleted: false,
      });

      const [deletedRow] = await db
        .select()
        .from(financialAttachments)
        .where(eq(financialAttachments.publicId, p3.finalized.publicId));
      expect(deletedRow!.status).toBe("DELETED");
      expect(deletedRow!.deleteAttempts).toBe(2);
      expect(deletedRow!.deleteError).toBeNull();
      expect(deletedRow!.deletedAt).not.toBeNull();

      // Remaining active attachments on PROJECT_PAYMENT = 2
      const remainingPayments = await listAttachmentsForTransaction(
        "PROJECT_PAYMENT",
        payRes.data!.publicId,
      );
      expect(remainingPayments!.attachments).toHaveLength(2);
      expect(
        remainingPayments!.attachments.map((a) => a.publicId).sort(),
      ).toEqual([p1.finalized.publicId, p2.finalized.publicId].sort());

      // 6. Voiding a transaction preserves historical attachments untouched
      const voidExpRes = await voidProjectExpenseService(
        memberA,
        {
          projectPublicId: projectRes.data!.publicId,
          expensePublicId: pExpRes.data!.publicId,
          voidReason: "Entered duplicate hosting invoice",
        },
        testCtx,
      );
      expect(voidExpRes.ok, voidExpRes.error).toBe(true);

      const voidedExpAttachments = await listAttachmentsForTransaction(
        "PROJECT_EXPENSE",
        pExpRes.data!.publicId,
      );
      expect(voidedExpAttachments!.isVoided).toBe(true);
      expect(voidedExpAttachments!.attachments).toHaveLength(1);
      expect(voidedExpAttachments!.attachments[0]!.publicId).toBe(
        pe1.finalized.publicId,
      );
      expect(
        await getAttachmentForFileDelivery(
          pe1.finalized.publicId,
          "PROJECT_EXPENSE",
          pExpRes.data!.publicId,
        ),
      ).not.toBeNull();

      // 7. Archived project enforces read-only on upload & delete while preserving viewing
      const compRes = await updateProjectStatusService(
        superAdmin,
        {
          projectPublicId: projectRes.data!.publicId,
          status: "COMPLETED",
        },
        testCtx,
      );
      expect(compRes.ok).toBe(true);

      const archRes = await archiveProjectService(
        superAdmin,
        {
          projectPublicId: projectRes.data!.publicId,
        },
        testCtx,
      );
      expect(archRes.ok).toBe(true);

      await expect(
        signReceiptUploadService(
          superAdmin,
          {
            transactionType: "PROJECT_PAYMENT",
            transactionPublicId: payRes.data!.publicId,
            originalFilename: "blocked-archived.pdf",
            mimeType: "application/pdf",
            fileSizeBytes: 12_000,
          },
          testCtx,
          {
            cloudinaryConfig: TEST_CLOUD_CONFIG,
            grantSecret: TEST_GRANT_SECRET,
            skipRateLimit: true,
          },
        ),
      ).rejects.toMatchObject({ status: 409, code: "ARCHIVED_READ_ONLY" });

      await expect(
        deleteReceiptAttachmentService(
          superAdmin,
          {
            attachmentPublicId: p1.finalized.publicId,
            transactionType: "PROJECT_PAYMENT",
            transactionPublicId: payRes.data!.publicId,
            deleteReason: "Should be blocked on archived project",
          },
          testCtx,
          {
            destroyAsset: async () => ({ ok: true, result: "ok" }),
          },
        ),
      ).rejects.toMatchObject({ status: 409, code: "ARCHIVED_READ_ONLY" });

      // Historical attachment still viewable & deliverable while archived
      const archivedView = await listAttachmentsForTransaction(
        "PROJECT_PAYMENT",
        payRes.data!.publicId,
      );
      expect(archivedView!.isReadOnly).toBe(true);
      expect(archivedView!.attachments).toHaveLength(2);
      expect(
        await getAttachmentForFileDelivery(
          p1.finalized.publicId,
          "PROJECT_PAYMENT",
          payRes.data!.publicId,
        ),
      ).not.toBeNull();

      // Restore project before cleanup
      const unarchRes = await restoreProjectService(
        superAdmin,
        { projectPublicId: projectRes.data!.publicId },
        testCtx,
      );
      expect(unarchRes.ok).toBe(true);

      // 8. Verify audit logs recorded for upload, delete failure, and delete success without secrets
      const qaAuditRows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.userAgent, testCtx.userAgent));

      const actions = new Set(qaAuditRows.map((a) => a.action));
      expect(actions.has(AUDIT_ACTIONS.RECEIPT_ATTACHMENT_UPLOADED)).toBe(true);
      expect(actions.has(AUDIT_ACTIONS.RECEIPT_ATTACHMENT_DELETE_FAILED)).toBe(
        true,
      );
      expect(actions.has(AUDIT_ACTIONS.RECEIPT_ATTACHMENT_DELETED)).toBe(true);

      const serializedAudit = JSON.stringify(qaAuditRows);
      expect(serializedAudit).not.toContain(TEST_CLOUD_CONFIG.apiSecret);
      expect(serializedAudit).not.toContain("res.cloudinary.com");
      expect(serializedAudit).not.toContain(TEST_CLOUD_CONFIG.apiKey);
    }, 60_000);
  },
);
