"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Pencil,
  Plus,
  Receipt,
  Tag,
  Trash2,
} from "lucide-react";
import { formatPaiseToInr, paiseToInputString } from "@/lib/money-simplified";
import {
  createCompanyExpenseAction,
  createCompanyIncomeAction,
  createExpenseCategoryAction,
  deleteCompanyExpenseAction,
  deleteCompanyIncomeAction,
  deleteExpenseCategoryAction,
  renameExpenseCategoryAction,
  toggleExpenseCategoryActiveAction,
  updateCompanyExpenseAction,
  updateCompanyIncomeAction,
} from "@/server/actions/simplified-company-finance";
import type {
  CompanyExpenseItemDto,
  CompanyFinanceWorkspaceDto,
  CompanyIncomeItemDto,
  ExpenseCategoryDto,
} from "@/server/queries/simplified-company-finance";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

type FinanceTab = "expenses" | "income" | "history" | "monthly" | "categories";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function makeIdemKey(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function SimplifiedCompanyFinanceClient({
  initialData,
}: {
  initialData: CompanyFinanceWorkspaceDto;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<FinanceTab>("expenses");
  const [expenses, setExpenses] = useState<CompanyExpenseItemDto[]>(
    initialData.companyExpenses,
  );
  const [incomes, setIncomes] = useState<CompanyIncomeItemDto[]>(
    initialData.companyIncomes,
  );
  const [categories, setCategories] = useState<ExpenseCategoryDto[]>(
    initialData.categories,
  );
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const activeCategories = categories.filter((c) => c.isActive);

  // Expense Form State
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [amountInr, setAmountInr] = useState("");
  const [categoryPublicId, setCategoryPublicId] = useState(
    activeCategories[0]?.publicId ?? "",
  );
  const [expenseDate, setExpenseDate] = useState(todayIso());
  const [employeeName, setEmployeeName] = useState("");
  const [salaryMonth, setSalaryMonth] = useState(currentMonth());
  const [notes, setNotes] = useState("");
  const [customFields, setCustomFields] = useState<
    Array<{ name: string; value: string }>
  >([]);
  const [idemKey, setIdemKey] = useState(makeIdemKey());
  const [deleteExpenseId, setDeleteExpenseId] = useState<string | null>(null);

  // Company Income Form State
  const [incomeFormMode, setIncomeFormMode] = useState<"add" | "edit" | null>(
    null,
  );
  const [editingIncomeId, setEditingIncomeId] = useState<string | null>(null);
  const [incomeSourceName, setIncomeSourceName] = useState("");
  const [incomeAmountInr, setIncomeAmountInr] = useState("");
  const [incomeDate, setIncomeDate] = useState(todayIso());
  const [incomeDescription, setIncomeDescription] = useState("");
  const [incomeNotes, setIncomeNotes] = useState("");
  const [incomeIdemKey, setIncomeIdemKey] = useState(makeIdemKey());
  const [deleteIncomeId, setDeleteIncomeId] = useState<string | null>(null);

  // Category Form State
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [renamingCatId, setRenamingCatId] = useState<string | null>(null);
  const [renameCatValue, setRenameCatValue] = useState("");

  const selectedCatObj = categories.find(
    (c) => c.publicId === categoryPublicId,
  );
  const isSalaryCategory =
    selectedCatObj?.name.trim().toLowerCase() === "salary";

  function handleMonthChange(nextMonth: string) {
    if (!nextMonth || nextMonth === "ALL") {
      router.push("/company-finance");
    } else {
      router.push(`/company-finance?month=${encodeURIComponent(nextMonth)}`);
    }
  }

  function openAddExpense() {
    setFormMode("add");
    setEditingId(null);
    setDescription("");
    setAmountInr("");
    setCategoryPublicId(activeCategories[0]?.publicId ?? "");
    setExpenseDate(todayIso());
    setEmployeeName("");
    setSalaryMonth(currentMonth());
    setNotes("");
    setCustomFields([]);
    setIdemKey(makeIdemKey());
    setFeedback(null);
  }

  function openEditExpense(item: CompanyExpenseItemDto) {
    setFormMode("edit");
    setEditingId(item.publicId);
    setDescription(item.description);
    setAmountInr(paiseToInputString(item.amountPaise));
    setCategoryPublicId(item.categoryPublicId);
    setExpenseDate(item.expenseDate);
    setEmployeeName(item.employeeName ?? "");
    setSalaryMonth(item.salaryMonth ?? currentMonth());
    setNotes(item.notes ?? "");
    setCustomFields(item.customFields ?? []);
    setFeedback(null);
  }

  function handleSaveExpense(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const payload = {
        description,
        amountInr,
        categoryPublicId,
        expenseDate,
        employeeName: isSalaryCategory ? employeeName : employeeName || null,
        salaryMonth: isSalaryCategory ? salaryMonth : null,
        notes,
        customFields: customFields.filter(
          (f) => f.name.trim().length > 0 && f.value.trim().length > 0,
        ),
        idempotencyKey: idemKey,
      };

      if (formMode === "add") {
        const res = await createCompanyExpenseAction(payload);
        if (!res.ok || !res.data?.expense) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not record expense.",
          });
          return;
        }
        setExpenses((prev) => {
          if (prev.some((x) => x.publicId === res.data!.expense.publicId)) {
            return prev;
          }
          return [res.data!.expense, ...prev];
        });
        setFormMode(null);
        setIdemKey(makeIdemKey());
        setFeedback({ type: "ok", text: res.message ?? "Expense recorded." });
        router.refresh();
      } else if (formMode === "edit" && editingId) {
        const res = await updateCompanyExpenseAction({
          ...payload,
          expensePublicId: editingId,
        });
        if (!res.ok || !res.data?.expense) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not update expense.",
          });
          return;
        }
        setExpenses((prev) =>
          prev.map((x) =>
            x.publicId === editingId ? res.data!.expense : x,
          ),
        );
        setFormMode(null);
        setFeedback({ type: "ok", text: res.message ?? "Expense updated." });
        router.refresh();
      }
    });
  }

  function handleConfirmDeleteExpense() {
    if (!deleteExpenseId) return;
    const id = deleteExpenseId;
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteCompanyExpenseAction(id);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not delete expense.",
        });
        return;
      }
      setExpenses((prev) => prev.filter((x) => x.publicId !== id));
      setDeleteExpenseId(null);
      setFeedback({ type: "ok", text: "Expense deleted." });
      router.refresh();
    });
  }

  function openAddIncome() {
    setIncomeFormMode("add");
    setEditingIncomeId(null);
    setIncomeSourceName("");
    setIncomeAmountInr("");
    setIncomeDate(todayIso());
    setIncomeDescription("");
    setIncomeNotes("");
    setIncomeIdemKey(makeIdemKey());
    setFeedback(null);
  }

  function openEditIncome(item: CompanyIncomeItemDto) {
    setIncomeFormMode("edit");
    setEditingIncomeId(item.publicId);
    setIncomeSourceName(item.sourceName);
    setIncomeAmountInr(paiseToInputString(item.amountPaise));
    setIncomeDate(item.incomeDate);
    setIncomeDescription(item.description);
    setIncomeNotes(item.notes ?? "");
    setFeedback(null);
  }

  function handleSaveIncome(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const payload = {
        sourceName: incomeSourceName,
        amountInr: incomeAmountInr,
        incomeDate,
        description: incomeDescription,
        notes: incomeNotes,
        idempotencyKey: incomeIdemKey,
      };

      if (incomeFormMode === "add") {
        const res = await createCompanyIncomeAction(payload);
        if (!res.ok || !res.data?.income) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not record company income.",
          });
          return;
        }
        setIncomes((prev) => {
          if (prev.some((x) => x.publicId === res.data!.income.publicId)) {
            return prev;
          }
          return [res.data!.income, ...prev];
        });
        setIncomeFormMode(null);
        setIncomeIdemKey(makeIdemKey());
        setFeedback({
          type: "ok",
          text: res.message ?? "Company income recorded.",
        });
        router.refresh();
      } else if (incomeFormMode === "edit" && editingIncomeId) {
        const res = await updateCompanyIncomeAction({
          ...payload,
          incomePublicId: editingIncomeId,
        });
        if (!res.ok || !res.data?.income) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not update company income.",
          });
          return;
        }
        setIncomes((prev) =>
          prev.map((x) =>
            x.publicId === editingIncomeId ? res.data!.income : x,
          ),
        );
        setIncomeFormMode(null);
        setFeedback({
          type: "ok",
          text: res.message ?? "Company income updated.",
        });
        router.refresh();
      }
    });
  }

  function handleConfirmDeleteIncome() {
    if (!deleteIncomeId) return;
    const id = deleteIncomeId;
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteCompanyIncomeAction(id);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not delete company income.",
        });
        return;
      }
      setIncomes((prev) => prev.filter((x) => x.publicId !== id));
      setDeleteIncomeId(null);
      setFeedback({ type: "ok", text: "Company income deleted." });
      router.refresh();
    });
  }

  function handleAddCategory(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createExpenseCategoryAction({ name: newCategoryName });
      if (!res.ok || !res.data?.category) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not add category.",
        });
        return;
      }
      setCategories((prev) => [...prev, res.data!.category]);
      setNewCategoryName("");
      setShowCategoryModal(false);
      setFeedback({ type: "ok", text: res.message ?? "Category added." });
    });
  }

  function handleRenameCategory(e: FormEvent) {
    e.preventDefault();
    if (!renamingCatId) return;
    const catId = renamingCatId;
    setFeedback(null);
    startTransition(async () => {
      const res = await renameExpenseCategoryAction({
        categoryPublicId: catId,
        name: renameCatValue,
      });
      if (!res.ok || !res.data) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not rename category.",
        });
        return;
      }
      setCategories((prev) =>
        prev.map((c) =>
          c.publicId === catId ? { ...c, name: res.data!.name } : c,
        ),
      );
      setRenamingCatId(null);
      setFeedback({ type: "ok", text: res.message ?? "Category renamed." });
    });
  }

  function handleToggleCategory(cat: ExpenseCategoryDto) {
    setFeedback(null);
    startTransition(async () => {
      const res = await toggleExpenseCategoryActiveAction({
        categoryPublicId: cat.publicId,
        isActive: !cat.isActive,
      });
      if (!res.ok || !res.data) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not update category.",
        });
        return;
      }
      setCategories((prev) =>
        prev.map((c) =>
          c.publicId === cat.publicId
            ? { ...c, isActive: res.data!.isActive }
            : c,
        ),
      );
      setFeedback({ type: "ok", text: res.message ?? "Category updated." });
    });
  }

  function handleDeleteCategory(cat: ExpenseCategoryDto) {
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteExpenseCategoryAction(cat.publicId);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not delete category.",
        });
        return;
      }
      setCategories((prev) => prev.filter((c) => c.publicId !== cat.publicId));
      setFeedback({ type: "ok", text: res.message ?? "Category deleted." });
    });
  }

  const { summary } = initialData;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === "ok"
              ? "border-status-positive/30 bg-status-positive/10 text-status-positive"
              : "border-status-danger/30 bg-status-danger/10 text-status-danger"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Period Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-text-muted" />
          <span className="text-xs font-medium text-text-muted">Period:</span>
          <Button
            type="button"
            size="sm"
            variant={initialData.selectedMonth === "ALL" ? "primary" : "secondary"}
            onClick={() => handleMonthChange("ALL")}
          >
            All Time
          </Button>
          <Input
            type="month"
            aria-label="Filter by month"
            value={
              initialData.selectedMonth === "ALL"
                ? ""
                : initialData.selectedMonth
            }
            onChange={(e) => handleMonthChange(e.target.value || "ALL")}
            className="w-44"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={openAddIncome}>
            <Plus className="h-4 w-4" />
            Add Company Income
          </Button>
          <Button type="button" onClick={openAddExpense}>
            <Plus className="h-4 w-4" />
            Add Company Expense
          </Button>
        </div>
      </div>

      {/* Headline Totals: Total Income, Total Expenses, Net Cash Movement */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="border-status-positive/30">
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Total Income
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-status-positive">
              {formatPaiseToInr(summary.totalIncomePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Project + Company Income
            </p>
          </CardContent>
        </Card>

        <Card className="border-status-danger/30">
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Total Expenses
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-status-danger">
              {formatPaiseToInr(summary.totalExpensesPaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Project + Company Expenses
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Net Cash Movement
            </p>
            <p
              className={`mt-1.5 font-mono text-2xl font-bold ${
                summary.companyNetCashMovementPaise >= 0
                  ? "text-status-positive"
                  : "text-status-danger"
              }`}
            >
              {formatPaiseToInr(summary.companyNetCashMovementPaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Total Income − Total Expenses
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Breakdown Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Project Income Received
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-positive">
              {formatPaiseToInr(summary.projectIncomePaise)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Company Income (Other)
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-positive">
              {formatPaiseToInr(summary.companyIncomePaise)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Project Expenses
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-danger">
              {formatPaiseToInr(summary.projectExpensesPaise)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Company Expenses
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-danger">
              {formatPaiseToInr(summary.companyExpensesPaise)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Salaries Paid
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-text-primary">
              {formatPaiseToInr(summary.salariesPaidPaise)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Add / Edit Company Income Modal */}
      <Modal
        open={Boolean(incomeFormMode)}
        onClose={() => setIncomeFormMode(null)}
        title={
          incomeFormMode === "add"
            ? "Add Company Income"
            : "Edit Company Income"
        }
        description="Record non-project income received by the company (e.g., consulting, grants, refunds, or investments)."
        size="lg"
      >
        <form onSubmit={handleSaveIncome} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField
                  label="Income Source"
                  htmlFor="ci-source"
                  info="Where this income came from (e.g. Consulting, Grant, Refund, Investment)."
                  required
                >
                  <Input
                    id="ci-source"
                    value={incomeSourceName}
                    onChange={(e) => setIncomeSourceName(e.target.value)}
                    required
                  />
                </FormField>

                <FormField
                  label="Amount (INR)"
                  htmlFor="ci-amt"
                  info="Income amount received in INR (e.g. 25000 or 25000.00)."
                  required
                >
                  <Input
                    id="ci-amt"
                    value={incomeAmountInr}
                    onChange={(e) => setIncomeAmountInr(e.target.value)}
                    required
                  />
                </FormField>

                <FormField
                  label="Transaction Date"
                  htmlFor="ci-date"
                  info="Date the income was received."
                  required
                >
                  <Input
                    id="ci-date"
                    type="date"
                    value={incomeDate}
                    onChange={(e) => setIncomeDate(e.target.value)}
                    required
                  />
                </FormField>

                <FormField
                  label="Description"
                  htmlFor="ci-desc"
                  info="Short summary of this receipt (e.g. Q4 Advisory Retainer or Tax Refund)."
                  required
                >
                  <Input
                    id="ci-desc"
                    value={incomeDescription}
                    onChange={(e) => setIncomeDescription(e.target.value)}
                    required
                  />
                </FormField>
              </div>

              <FormField
                label="Notes (optional)"
                htmlFor="ci-notes"
                info="Optional UTR, payer details, or internal reference."
              >
                <Input
                  id="ci-notes"
                  value={incomeNotes}
                  onChange={(e) => setIncomeNotes(e.target.value)}
                />
              </FormField>

              <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIncomeFormMode(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={isPending}>
                  {incomeFormMode === "add" ? "Record Income" : "Save Changes"}
                </Button>
              </div>
            </form>
      </Modal>

      {/* Add / Edit Company Expense Modal */}
      <Modal
        open={Boolean(formMode)}
        onClose={() => setFormMode(null)}
        title={
          formMode === "add"
            ? "Add Company Expense"
            : "Edit Company Expense"
        }
        description="Record company-wide expenses. For salaries, select category Salary and enter employee name & salary month."
        size="lg"
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label="Category" htmlFor="ce-cat" required>
                  <select
                    id="ce-cat"
                    value={categoryPublicId}
                    onChange={(e) => setCategoryPublicId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-border-subtle bg-bg-canvas px-3 text-sm text-text-primary"
                    required
                  >
                    {activeCategories.map((c) => (
                      <option key={c.publicId} value={c.publicId}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField
                  label="Amount (INR)"
                  htmlFor="ce-amt"
                  info="Expense amount in INR (e.g. 5000 or 5000.00)."
                  required
                >
                  <Input
                    id="ce-amt"
                    value={amountInr}
                    onChange={(e) => setAmountInr(e.target.value)}
                    required
                  />
                </FormField>

                <FormField
                  label="Transaction Date"
                  htmlFor="ce-date"
                  info="Date the expense was paid."
                  required
                >
                  <Input
                    id="ce-date"
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    required
                  />
                </FormField>

                <FormField
                  label="Description"
                  htmlFor="ce-desc"
                  info="Brief summary of the expense (e.g. Office rent or December salary)."
                  required
                >
                  <Input
                    id="ce-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    required
                  />
                </FormField>
              </div>

              {isSalaryCategory && (
                <div className="grid grid-cols-1 gap-4 rounded-lg border border-brand-primary/30 bg-bg-canvas/60 p-3 sm:grid-cols-2">
                  <FormField
                    label="Employee Name"
                    htmlFor="ce-emp"
                    info="Full name of the employee receiving salary (e.g. Unais Kuruniyan)."
                  >
                    <Input
                      id="ce-emp"
                      value={employeeName}
                      onChange={(e) => setEmployeeName(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label="Salary Month"
                    htmlFor="ce-sal-month"
                    info="Payroll month in YYYY-MM format (e.g. 2026-12)."
                  >
                    <Input
                      id="ce-sal-month"
                      type="month"
                      value={salaryMonth}
                      onChange={(e) => setSalaryMonth(e.target.value)}
                    />
                  </FormField>
                </div>
              )}

              <FormField
                label="Notes (optional)"
                htmlFor="ce-notes"
                info="Optional invoice number, UTR, or internal reference."
              >
                <Input
                  id="ce-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </FormField>

              {/* Dynamic Custom Fields */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-muted">
                    Optional Custom Fields
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setCustomFields((prev) => [
                        ...prev,
                        { name: "", value: "" },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Field
                  </Button>
                </div>
                {customFields.map((cf, idx) => (
                  <div key={idx} className="flex gap-2">
                    <Input
                      value={cf.name}
                      onChange={(e) =>
                        setCustomFields((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item,
                          ),
                        )
                      }
                      aria-label="Custom field name"
                      className="w-1/3"
                    />
                    <Input
                      value={cf.value}
                      onChange={(e) =>
                        setCustomFields((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, value: e.target.value } : item,
                          ),
                        )
                      }
                      aria-label="Custom field value"
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setCustomFields((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setFormMode(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={isPending}>
                  {formMode === "add" ? "Record Expense" : "Save Changes"}
                </Button>
              </div>
            </form>
      </Modal>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border-subtle pb-3">
        {(
          [
            { id: "expenses", label: `Company Expenses (${expenses.length})` },
            { id: "income", label: `Company Income (${incomes.length})` },
            {
              id: "history",
              label: `Transaction History (${initialData.transactions.length})`,
            },
            {
              id: "monthly",
              label: `Monthly Summaries (${initialData.monthlySummaries.length})`,
            },
            { id: "categories", label: `Categories (${categories.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`min-h-9 rounded-lg px-3.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === t.id
                ? "bg-brand-primary text-white"
                : "border border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Company Expenses */}
      {activeTab === "expenses" && (
        <Card>
          <CardContent className="p-4 space-y-3">
            {deleteExpenseId && (
              <div className="flex items-center justify-between rounded-lg border border-status-danger/40 bg-bg-canvas p-3 text-sm">
                <span>Confirm deleting this company expense?</span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    loading={isPending}
                    onClick={handleConfirmDeleteExpense}
                  >
                    Delete
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setDeleteExpenseId(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {expenses.length === 0 ? (
              <div className="py-8 text-center">
                <Receipt className="mx-auto h-9 w-9 text-text-muted" />
                <p className="mt-2 text-sm text-text-muted">
                  No company expenses recorded for this period.
                </p>
              </div>
            ) : (
              expenses.map((ex) => (
                <div
                  key={ex.publicId}
                  className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-status-danger">
                        {formatPaiseToInr(ex.amountPaise)}
                      </span>
                      <Badge tone="neutral">{ex.categoryName}</Badge>
                      <span className="text-sm font-medium text-text-primary">
                        {ex.description}
                      </span>
                    </div>
                    <p className="text-xs text-text-muted">
                      {ex.expenseDate}
                      {ex.employeeName ? ` · Employee: ${ex.employeeName}` : ""}
                      {ex.salaryMonth ? ` · Salary Month: ${ex.salaryMonth}` : ""}
                      {ex.notes ? ` · ${ex.notes}` : ""}
                    </p>
                    {ex.customFields.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ex.customFields.map((cf, i) => (
                          <Badge key={i} tone="info">
                            {cf.name}: {cf.value}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditExpense(ex)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => setDeleteExpenseId(ex.publicId)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 1B: Company Income */}
      {activeTab === "income" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Non-Project Company Income
            </CardTitle>
            <CardDescription>
              Direct company receipts outside of project contracts (consulting,
              refunds, grants, investments).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {deleteIncomeId && (
              <div className="flex items-center justify-between rounded-lg border border-status-danger/40 bg-bg-canvas p-3 text-sm">
                <span>Confirm deleting this company income record?</span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    loading={isPending}
                    onClick={handleConfirmDeleteIncome}
                  >
                    Confirm Delete
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setDeleteIncomeId(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {incomes.length === 0 ? (
              <p className="py-6 text-center text-sm text-text-muted">
                No non-project company income recorded for this period.
              </p>
            ) : (
              incomes.map((inc) => (
                <div
                  key={inc.publicId}
                  className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="positive">{inc.sourceName}</Badge>
                      <span className="text-sm font-medium text-text-primary">
                        {inc.description}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-text-muted">
                      {inc.incomeDate}
                      {inc.notes ? ` · ${inc.notes}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-sm font-semibold text-status-positive">
                      +{formatPaiseToInr(inc.amountPaise)}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditIncome(inc)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => setDeleteIncomeId(inc.publicId)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 2: Unified Transaction History */}
      {activeTab === "history" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Consolidated Transaction History
            </CardTitle>
            <CardDescription>
              Live aggregation from project payments, project expenses, and
              company expenses — zero duplicate entries.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {initialData.transactions.length === 0 ? (
              <p className="py-6 text-center text-sm text-text-muted">
                No transactions recorded for this period.
              </p>
            ) : (
              initialData.transactions.map((tx) => (
                <div
                  key={tx.id}
                  className="flex flex-col gap-1 rounded-lg border border-border-subtle bg-bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={tx.direction === "INFLOW" ? "positive" : "neutral"}
                      >
                        {tx.category}
                      </Badge>
                      <span className="text-sm font-medium text-text-primary">
                        {tx.description}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-text-muted">
                      {tx.date}
                      {tx.projectName && tx.projectPublicId && (
                        <>
                          {" · Project: "}
                          <Link
                            href={`/projects/${tx.projectPublicId}`}
                            className="text-brand-accent hover:underline"
                          >
                            {tx.projectName}
                          </Link>
                        </>
                      )}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-sm font-semibold ${
                      tx.direction === "INFLOW"
                        ? "text-status-positive"
                        : "text-status-danger"
                    }`}
                  >
                    {tx.direction === "INFLOW" ? "+" : "-"}
                    {formatPaiseToInr(tx.amountPaise)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: Monthly Summaries */}
      {activeTab === "monthly" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Monthly Summaries</CardTitle>
            <CardDescription>
              Month-by-month breakdown of actual receipts, project expenses,
              company expenses, and net cash movement.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {initialData.monthlySummaries.length === 0 ? (
              <p className="py-6 text-center text-sm text-text-muted">
                No monthly data yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-text-muted">
                    <th className="py-2 pr-4">Month</th>
                    <th className="py-2 pr-4">Total Income</th>
                    <th className="py-2 pr-4">Total Expenses</th>
                    <th className="py-2 pr-4">Project Income</th>
                    <th className="py-2 pr-4">Company Income</th>
                    <th className="py-2 pr-4">Project Expenses</th>
                    <th className="py-2 pr-4">Company Expenses</th>
                    <th className="py-2">Net Cash Movement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {initialData.monthlySummaries.map((m) => (
                    <tr key={m.month}>
                      <td className="py-2.5 pr-4 font-mono font-semibold text-text-primary">
                        {m.month}
                      </td>
                      <td className="py-2.5 pr-4 font-mono font-semibold text-status-positive">
                        {formatPaiseToInr(
                          m.projectIncomePaise + m.companyIncomePaise,
                        )}
                      </td>
                      <td className="py-2.5 pr-4 font-mono font-semibold text-status-danger">
                        {formatPaiseToInr(
                          m.projectExpensesPaise + m.companyExpensesPaise,
                        )}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-status-positive">
                        {formatPaiseToInr(m.projectIncomePaise)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-status-positive">
                        {formatPaiseToInr(m.companyIncomePaise)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-status-danger">
                        {formatPaiseToInr(m.projectExpensesPaise)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-status-danger">
                        {formatPaiseToInr(m.companyExpensesPaise)}
                      </td>
                      <td
                        className={`py-2.5 font-mono font-semibold ${
                          m.netCashMovementPaise >= 0
                            ? "text-status-positive"
                            : "text-status-danger"
                        }`}
                      >
                        {formatPaiseToInr(m.netCashMovementPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 4: Categories */}
      {activeTab === "categories" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Tag className="h-4 w-4 text-brand-accent" />
              Expense Categories ({categories.length})
            </h3>
            <Button type="button" size="sm" onClick={() => setShowCategoryModal(true)}>
              <Plus className="h-4 w-4" />
              Add Category
            </Button>
          </div>

          <Modal
            open={showCategoryModal}
            onClose={() => setShowCategoryModal(false)}
            title="Add Custom Expense Category"
            size="sm"
          >
            <form onSubmit={handleAddCategory} className="space-y-4">
              <FormField
                label="Category Name"
                htmlFor="new-cat-name"
                info="Name for the expense category (e.g. Food, Marketing, Travel)."
                required
              >
                <Input
                  id="new-cat-name"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  required
                />
              </FormField>
              <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowCategoryModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={isPending}>
                  <Plus className="h-4 w-4" />
                  Add Category
                </Button>
              </div>
            </form>
          </Modal>

          <Modal
            open={Boolean(renamingCatId)}
            onClose={() => setRenamingCatId(null)}
            title="Rename Expense Category"
            size="sm"
          >
            <form onSubmit={handleRenameCategory} className="space-y-4">
              <FormField label="Category Name" htmlFor="rename-cat-name" required>
                <Input
                  id="rename-cat-name"
                  value={renameCatValue}
                  onChange={(e) => setRenameCatValue(e.target.value)}
                  required
                />
              </FormField>
              <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setRenamingCatId(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={isPending}>
                  Save
                </Button>
              </div>
            </form>
          </Modal>

          <Card>
            <CardContent className="p-4 space-y-2">
              {categories.map((cat) => (
                <div
                  key={cat.publicId}
                  className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-text-primary">
                      {cat.name}
                    </span>
                    {cat.isSystem && <Badge tone="info">System</Badge>}
                    <Badge tone={cat.isActive ? "positive" : "danger"}>
                      {cat.isActive ? "Active" : "Disabled"}
                    </Badge>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setRenamingCatId(cat.publicId);
                        setRenameCatValue(cat.name);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Rename
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isPending}
                      onClick={() => handleToggleCategory(cat)}
                    >
                      {cat.isActive ? "Disable" : "Enable"}
                    </Button>
                    {!cat.isSystem && (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={isPending}
                        onClick={() => handleDeleteCategory(cat)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
