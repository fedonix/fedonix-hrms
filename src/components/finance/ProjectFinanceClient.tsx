"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Pencil, Plus, Wallet } from "lucide-react";
import { formatIstDateTime } from "@/lib/dates";
import { PAYMENT_TYPE_LABELS } from "@/lib/validators/finance";
import type { FinancialAccountOptionDto } from "@/server/queries/company-finance";
import type {
  ProjectExpenseDto,
  ProjectFinanceWorkspaceDto,
  ProjectPaymentDto,
  ProjectPaymentRefundDto,
} from "@/server/queries/finance";
import { Button } from "@/components/ui/Button";
import {
  ReceiptAttachmentsModal,
  type ReceiptModalTarget,
} from "@/components/attachments/ReceiptAttachmentsModal";
import { AddExpenseModal } from "@/components/finance/AddExpenseModal";
import { AddPaymentModal } from "@/components/finance/AddPaymentModal";
import { AddRefundModal } from "@/components/finance/AddRefundModal";
import { ContractAmountModal } from "@/components/finance/ContractAmountModal";
import { ProjectExpensesSection } from "@/components/finance/ProjectExpensesSection";
import { ProjectFinanceSummaryCards } from "@/components/finance/ProjectFinanceSummaryCards";
import { ProjectPaymentsSection } from "@/components/finance/ProjectPaymentsSection";
import {
  VoidLedgerEntryModal,
  type VoidTargetSummary,
} from "@/components/finance/VoidLedgerEntryModal";

export function ProjectFinanceClient({
  data,
  businessDate,
  categorySuggestions,
  accounts = [],
}: {
  data: ProjectFinanceWorkspaceDto;
  businessDate: string;
  categorySuggestions: string[];
  accounts?: FinancialAccountOptionDto[];
}) {
  const router = useRouter();
  const [contractOpen, setContractOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [refundTargetPayment, setRefundTargetPayment] =
    useState<ProjectPaymentDto | null>(null);
  const [voidTarget, setVoidTarget] = useState<VoidTargetSummary | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<ReceiptModalTarget | null>(
    null,
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const { project, summary } = data;

  function openVoidPayment(payment: ProjectPaymentDto) {
    setVoidTarget({
      kind: "PAYMENT",
      publicId: payment.publicId,
      code: payment.paymentCode,
      label: `${PAYMENT_TYPE_LABELS[payment.paymentType]} Payment`,
      date: payment.paymentDate,
      amountPaise: payment.amountPaise,
      subtitle: payment.description ?? payment.referenceNumber,
    });
  }

  function openVoidRefund(refund: ProjectPaymentRefundDto) {
    setVoidTarget({
      kind: "REFUND",
      publicId: refund.publicId,
      code: refund.refundCode,
      label: `Client Refund (${refund.paymentCode})`,
      date: refund.refundDate,
      amountPaise: refund.amountPaise,
      subtitle: refund.reason,
    });
  }

  function openVoidExpense(expense: ProjectExpenseDto) {
    setVoidTarget({
      kind: "EXPENSE",
      publicId: expense.publicId,
      code: expense.expenseCode,
      label: expense.category,
      date: expense.expenseDate,
      amountPaise: expense.amountPaise,
      subtitle: expense.description,
    });
  }

  return (
    <div className="space-y-6">
      {/* Archived Read-Only Banner */}
      {project.isArchived && (
        <div className="flex flex-col gap-3 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3.5 text-xs text-status-warning sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Archived Project — Finance Read-Only Mode
              </p>
              <p className="mt-0.5 opacity-90">
                Archived
                {project.archivedAt
                  ? ` ${formatIstDateTime(project.archivedAt)}`
                  : ""}
                . All historical payments, expenses, and financial metrics
                remain visible, but recording, editing, or voiding financial
                entries is blocked until the project is restored.
              </p>
            </div>
          </div>
          <Link
            href={`/projects/${project.publicId}`}
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg border border-status-warning/40 bg-bg-surface/60 px-3 text-xs font-medium text-status-warning hover:bg-bg-surface transition-colors"
          >
            Go to Project Details
          </Link>
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            Project Financial Ledger
          </h2>
          <p className="mt-0.5 text-xs text-text-muted">
            All amounts stored in exact integer paise (INR). Available Cash and
            Project Profit are tracked separately.
          </p>
        </div>

        {!project.isArchived && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setContractOpen(true)}
            >
              <Pencil className="h-3.5 w-3.5" />
              Contract Value
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setExpenseOpen(true)}
            >
              <Wallet className="h-3.5 w-3.5" />
              Add Expense
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setPaymentOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Payment
            </Button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-status-positive/35 bg-status-positive-bg px-4 py-3 text-xs text-status-positive"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 6 Canonical KPI Cards */}
      <ProjectFinanceSummaryCards
        summary={summary}
        isArchived={project.isArchived}
        onEditContract={() => setContractOpen(true)}
      />

      {/* Payment Ledger */}
      <ProjectPaymentsSection
        payments={data.payments}
        refunds={data.refunds}
        grossTotalPaise={summary.grossReceivedPaise}
        refundTotalPaise={summary.totalRefundedPaise}
        activeTotalPaise={summary.netReceivedPaise}
        voidedCount={data.voidedPaymentCount}
        isArchived={project.isArchived}
        onAddPayment={() => setPaymentOpen(true)}
        onVoidPayment={openVoidPayment}
        onRefundPayment={(payment) => setRefundTargetPayment(payment)}
        onVoidRefund={openVoidRefund}
        onOpenReceipts={(payment) =>
          setReceiptTarget({
            transactionType: "PROJECT_PAYMENT",
            transactionPublicId: payment.publicId,
            referenceCode: payment.paymentCode,
            subtitle: payment.description ?? `${PAYMENT_TYPE_LABELS[payment.paymentType]} Payment`,
          })
        }
      />

      {/* Project Expense Ledger */}
      <ProjectExpensesSection
        expenses={data.expenses}
        activeTotalPaise={summary.projectExpensesPaise}
        voidedCount={data.voidedExpenseCount}
        isArchived={project.isArchived}
        onAddExpense={() => setExpenseOpen(true)}
        onVoidExpense={openVoidExpense}
        onOpenReceipts={(expense) =>
          setReceiptTarget({
            transactionType: "PROJECT_EXPENSE",
            transactionPublicId: expense.publicId,
            referenceCode: expense.expenseCode,
            subtitle: `${expense.category} · ${expense.description}`,
          })
        }
      />

      {/* Modals */}
      <ContractAmountModal
        open={contractOpen}
        onClose={() => setContractOpen(false)}
        projectPublicId={project.publicId}
        projectCode={project.projectCode}
        currentContractAmountPaise={summary.contractAmountPaise}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <AddPaymentModal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        projectPublicId={project.publicId}
        projectCode={project.projectCode}
        businessDate={businessDate}
        accounts={accounts}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <AddRefundModal
        open={refundTargetPayment !== null}
        onClose={() => setRefundTargetPayment(null)}
        projectPublicId={project.publicId}
        projectCode={project.projectCode}
        payment={refundTargetPayment}
        businessDate={businessDate}
        accounts={accounts}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <AddExpenseModal
        open={expenseOpen}
        onClose={() => setExpenseOpen(false)}
        projectPublicId={project.publicId}
        projectCode={project.projectCode}
        businessDate={businessDate}
        categorySuggestions={categorySuggestions}
        accounts={accounts}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <VoidLedgerEntryModal
        open={voidTarget !== null}
        onClose={() => setVoidTarget(null)}
        projectPublicId={project.publicId}
        target={voidTarget}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <ReceiptAttachmentsModal
        target={receiptTarget}
        onClose={() => setReceiptTarget(null)}
        onChanged={() => router.refresh()}
      />
    </div>
  );
}
