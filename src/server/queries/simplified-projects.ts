import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  projectCustomFields,
  projectExpenses,
  projectPayments,
  projects,
  type SimplifiedProjectStatus,
} from "@/db/schema/simplified";
import { isDatabaseConfigured } from "@/lib/env";
import {
  calculateSimplifiedProjectFinance,
  type SimplifiedProjectFinanceSummary,
} from "@/lib/money-simplified";
import { requireMemberAccess } from "@/server/auth/guards";
import {
  loadMaskedCredentialsForProject,
  type SimplifiedCredentialDto,
} from "@/server/queries/simplified-credentials";

export interface SimplifiedProjectListItem {
  publicId: string;
  name: string;
  status: SimplifiedProjectStatus;
  startDate: string | null;
  completionDate: string | null;
  bdaExecutiveName: string | null;
  contractAmountPaise: number;
  receivedPaise: number;
  pendingPaise: number;
  overpaymentPaise: number;
  updatedAt: string;
}

export interface SimplifiedCustomFieldDto {
  publicId: string;
  fieldName: string;
  fieldValue: string;
  sortOrder: number;
}

export interface SimplifiedPaymentDto {
  publicId: string;
  amountPaise: number;
  paymentDate: string;
  description: string | null;
  paymentMethod: string | null;
  referenceNumber: string | null;
  createdAt: string;
}

export interface SimplifiedExpenseDto {
  publicId: string;
  category: string;
  amountPaise: number;
  expenseDate: string;
  description: string;
  recipient: string | null;
  notes: string | null;
  createdAt: string;
}

export interface SimplifiedProjectWorkspaceDto {
  project: {
    publicId: string;
    name: string;
    status: SimplifiedProjectStatus;
    startDate: string | null;
    completionDate: string | null;
    description: string | null;
    websiteUrl: string | null;
    bdaExecutiveName: string | null;
    contractAmountPaise: number;
    createdAt: string;
    updatedAt: string;
  };
  customFields: SimplifiedCustomFieldDto[];
  payments: SimplifiedPaymentDto[];
  expenses: SimplifiedExpenseDto[];
  credentials: SimplifiedCredentialDto[];
  financeSummary: SimplifiedProjectFinanceSummary;
}

export async function listSimplifiedProjects(filter?: {
  q?: string;
  status?: string;
}): Promise<SimplifiedProjectListItem[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const conditions = [];

  if (
    filter?.status &&
    filter.status !== "ALL" &&
    ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"].includes(
      filter.status,
    )
  ) {
    conditions.push(
      eq(projects.status, filter.status as SimplifiedProjectStatus),
    );
  }

  if (filter?.q && filter.q.trim().length > 0) {
    const pattern = `%${filter.q.trim().toLowerCase()}%`;
    conditions.push(sql`LOWER(${projects.name}) LIKE ${pattern}`);
  }

  const projectRows = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      name: projects.name,
      status: projects.status,
      startDate: projects.startDate,
      completionDate: projects.completionDate,
      bdaExecutiveName: projects.bdaExecutiveName,
      contractAmountPaise: projects.contractAmountPaise,
      updatedAt: projects.updatedAt,
    })
    .from(projects)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(projects.updatedAt), desc(projects.id));

  if (projectRows.length === 0) return [];

  const projectIds = projectRows.map((p) => p.id);
  const paymentSums = await db
    .select({
      projectId: projectPayments.projectId,
      totalReceived: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)`,
    })
    .from(projectPayments)
    .where(inArray(projectPayments.projectId, projectIds))
    .groupBy(projectPayments.projectId);

  const receivedMap = new Map<number, bigint>(
    paymentSums.map((r) => [r.projectId, BigInt(r.totalReceived ?? "0")]),
  );

  return projectRows.map((p) => {
    const contractBig = BigInt(p.contractAmountPaise);
    const receivedBig = receivedMap.get(p.id) ?? 0n;
    const pendingBig = contractBig > receivedBig ? contractBig - receivedBig : 0n;
    const overpaymentBig =
      receivedBig > contractBig ? receivedBig - contractBig : 0n;

    return {
      publicId: p.publicId,
      name: p.name,
      status: p.status,
      startDate: p.startDate,
      completionDate: p.completionDate,
      bdaExecutiveName: p.bdaExecutiveName,
      contractAmountPaise: Number(contractBig),
      receivedPaise: Number(receivedBig),
      pendingPaise: Number(pendingBig),
      overpaymentPaise: Number(overpaymentBig),
      updatedAt: p.updatedAt.toISOString(),
    };
  });
}

export async function getSimplifiedProjectWorkspace(
  publicId: string,
): Promise<SimplifiedProjectWorkspaceDto | null> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return null;

  const db = getDb();
  const projectRows = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      name: projects.name,
      status: projects.status,
      startDate: projects.startDate,
      completionDate: projects.completionDate,
      description: projects.description,
      websiteUrl: projects.websiteUrl,
      bdaExecutiveName: projects.bdaExecutiveName,
      contractAmountPaise: projects.contractAmountPaise,
      createdAt: projects.createdAt,
      updatedAt: projects.updatedAt,
    })
    .from(projects)
    .where(eq(projects.publicId, publicId))
    .limit(1);

  const proj = projectRows[0];
  if (!proj) return null;

  const [fields, payments, expenses, projectCredentials] = await Promise.all([
    db
      .select({
        publicId: projectCustomFields.publicId,
        fieldName: projectCustomFields.fieldName,
        fieldValue: projectCustomFields.fieldValue,
        sortOrder: projectCustomFields.sortOrder,
      })
      .from(projectCustomFields)
      .where(eq(projectCustomFields.projectId, proj.id))
      .orderBy(asc(projectCustomFields.sortOrder), asc(projectCustomFields.id)),

    db
      .select({
        publicId: projectPayments.publicId,
        amountPaise: projectPayments.amountPaise,
        paymentDate: projectPayments.paymentDate,
        description: projectPayments.description,
        paymentMethod: projectPayments.paymentMethod,
        referenceNumber: projectPayments.referenceNumber,
        createdAt: projectPayments.createdAt,
      })
      .from(projectPayments)
      .where(eq(projectPayments.projectId, proj.id))
      .orderBy(desc(projectPayments.paymentDate), desc(projectPayments.id)),

    db
      .select({
        publicId: projectExpenses.publicId,
        category: projectExpenses.category,
        amountPaise: projectExpenses.amountPaise,
        expenseDate: projectExpenses.expenseDate,
        description: projectExpenses.description,
        recipient: projectExpenses.recipient,
        notes: projectExpenses.notes,
        createdAt: projectExpenses.createdAt,
      })
      .from(projectExpenses)
      .where(eq(projectExpenses.projectId, proj.id))
      .orderBy(desc(projectExpenses.expenseDate), desc(projectExpenses.id)),

    loadMaskedCredentialsForProject(proj.id),
  ]);

  const financeSummary = calculateSimplifiedProjectFinance({
    contractAmountPaise: proj.contractAmountPaise,
    paymentAmountsPaise: payments.map((p) => p.amountPaise),
    expenses: expenses.map((e) => ({
      amountPaise: e.amountPaise,
      category: e.category,
    })),
  });

  return {
    project: {
      publicId: proj.publicId,
      name: proj.name,
      status: proj.status,
      startDate: proj.startDate,
      completionDate: proj.completionDate,
      description: proj.description,
      websiteUrl: proj.websiteUrl,
      bdaExecutiveName: proj.bdaExecutiveName,
      contractAmountPaise: proj.contractAmountPaise,
      createdAt: proj.createdAt.toISOString(),
      updatedAt: proj.updatedAt.toISOString(),
    },
    customFields: fields,
    payments: payments.map((p) => ({
      ...p,
      createdAt: p.createdAt.toISOString(),
    })),
    expenses: expenses.map((e) => ({
      ...e,
      createdAt: e.createdAt.toISOString(),
    })),
    credentials: projectCredentials,
    financeSummary,
  };
}
