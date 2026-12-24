"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Receipt } from "lucide-react";
import { formatPaiseToInr } from "@/lib/money-simplified";
import { addProjectExpenseAction } from "@/server/actions/simplified-projects";
import type {
  ActiveMemberOptionDto,
  QuickProjectOptionDto,
} from "@/server/queries/simplified-company-finance";
import { Button } from "@/components/ui/Button";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";
import { RecipientSelectInput } from "@/components/dashboard/RecipientSelectInput";

const EXPENSE_CATEGORIES = [
  "Commission",
  "Domain / Hosting",
  "Software / API",
  "Design / Assets",
  "Outsourcing",
  "Other",
] as const;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeIdempotencyKey(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function QuickAddExpenseButton({
  projects,
  activeMembers,
  bdaExecutives,
}: {
  projects: QuickProjectOptionDto[];
  activeMembers: ActiveMemberOptionDto[];
  bdaExecutives: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const [projectPublicId, setProjectPublicId] = useState(
    projects[0]?.publicId ?? "",
  );
  const [category, setCategory] = useState<string>("Other");
  const [amountInr, setAmountInr] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayIsoDate());
  const [recipient, setRecipient] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
    projectPublicId?: string;
    projectName?: string;
  } | null>(null);

  const selectedProject = useMemo(
    () => projects.find((p) => p.publicId === projectPublicId) ?? null,
    [projects, projectPublicId],
  );

  function handleOpen() {
    setFeedback(null);
    if (!projectPublicId && projects[0]) {
      setProjectPublicId(projects[0].publicId);
    }
    setIdempotencyKey(makeIdempotencyKey());
    setOpen(true);
  }

  function handleProjectChange(nextId: string) {
    setProjectPublicId(nextId);
    const nextProj = projects.find((p) => p.publicId === nextId);
    if (category === "Commission") {
      setRecipient(nextProj?.bdaExecutiveName ?? "");
    }
  }

  function handleCategoryChange(nextCategory: string) {
    setCategory(nextCategory);
    if (
      nextCategory === "Commission" &&
      !recipient.trim() &&
      selectedProject?.bdaExecutiveName
    ) {
      setRecipient(selectedProject.bdaExecutiveName);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!projectPublicId) {
      setFeedback({ type: "error", text: "Please select a project." });
      return;
    }

    const trimmedRecipient = recipient.trim();
    const resolvedDescription =
      description.trim() ||
      (category === "Commission"
        ? trimmedRecipient
          ? `BD Commission - ${trimmedRecipient}`
          : "BD Commission"
        : `${category} expense`);

    startTransition(async () => {
      const res = await addProjectExpenseAction({
        projectPublicId,
        category,
        amountInr,
        expenseDate,
        description: resolvedDescription,
        recipient: trimmedRecipient || null,
        notes: notes.trim() || null,
        idempotencyKey,
      });

      if (!res.ok || !res.data) {
        setFeedback({
          type: "error",
          text: res.error ?? "Failed to record expense.",
        });
        return;
      }

      const projName = selectedProject?.name ?? "project";
      setFeedback({
        type: "ok",
        text: `${category} of ${formatPaiseToInr(res.data.expense.amountPaise)} added to ${projName}.`,
        projectPublicId,
        projectName: projName,
      });
      setAmountInr("");
      setDescription("");
      setNotes("");
      setIdempotencyKey(makeIdempotencyKey());
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-brand-primary/40 bg-brand-muted px-3.5 text-xs font-medium text-brand-accent hover:border-brand-primary hover:bg-brand-primary/15 transition-colors cursor-pointer"
      >
        <Receipt className="h-3.5 w-3.5" />
        Quick Add Expense
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Quick Add Project Expense"
        description="Add an expense directly to any project without opening its workspace."
        size="md"
      >
        {projects.length === 0 ? (
          <div className="space-y-4">
            <Notice tone="info">
              No active projects available yet. Create a project first to log
              expenses.
            </Notice>
            <div className="flex justify-end">
              <Link
                href="/projects"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-xs font-medium text-white hover:bg-brand-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Go to Projects
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {feedback && (
              <Notice tone={feedback.type}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{feedback.text}</span>
                  {feedback.type === "ok" && feedback.projectPublicId && (
                    <Link
                      href={`/projects/${feedback.projectPublicId}`}
                      onClick={() => setOpen(false)}
                      className="font-medium underline"
                    >
                      Open {feedback.projectName}
                    </Link>
                  )}
                </div>
              </Notice>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Project" htmlFor="quick-exp-project" required>
                <Select
                  id="quick-exp-project"
                  value={projectPublicId}
                  onChange={(e) => handleProjectChange(e.target.value)}
                  disabled={isPending}
                >
                  {projects.map((p) => (
                    <option key={p.publicId} value={p.publicId}>
                      {p.name}
                      {p.bdaExecutiveName ? ` (BD: ${p.bdaExecutiveName})` : ""}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField label="Category" htmlFor="quick-exp-category" required>
                <Select
                  id="quick-exp-category"
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  disabled={isPending}
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Amount (INR)" htmlFor="quick-exp-amount" required>
                <Input
                  id="quick-exp-amount"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 2500.00"
                  value={amountInr}
                  onChange={(e) => setAmountInr(e.target.value)}
                  disabled={isPending}
                  required
                />
              </FormField>

              <FormField label="Expense Date" htmlFor="quick-exp-date" required>
                <Input
                  id="quick-exp-date"
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  disabled={isPending}
                  required
                />
              </FormField>
            </div>

            <FormField
              label="Recipient / BD Executive / Member"
              htmlFor="quick-exp-recipient"
              hint="Pick from BD executives & current members, or type any name."
            >
              <RecipientSelectInput
                id="quick-exp-recipient"
                value={recipient}
                onChange={setRecipient}
                projectBdaName={selectedProject?.bdaExecutiveName ?? null}
                activeMembers={activeMembers}
                bdaExecutives={bdaExecutives}
                disabled={isPending}
              />
            </FormField>

            <FormField
              label="Description"
              htmlFor="quick-exp-desc"
              hint={
                category === "Commission"
                  ? "Optional for Commission (auto-filled if left blank)."
                  : "What this expense was for."
              }
            >
              <Input
                id="quick-exp-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  category === "Commission"
                    ? "BD Commission"
                    : "e.g. Domain renewal or Hosting"
                }
                disabled={isPending}
                maxLength={500}
              />
            </FormField>

            <FormField label="Notes (Optional)" htmlFor="quick-exp-notes">
              <Input
                id="quick-exp-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any extra context or payment reference"
                disabled={isPending}
                maxLength={2000}
              />
            </FormField>

            <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setOpen(false)}
                disabled={isPending}
              >
                Close
              </Button>
              <Button type="submit" loading={isPending}>
                <Plus className="h-3.5 w-3.5" />
                Add Project Expense
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
