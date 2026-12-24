"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgePercent, Plus } from "lucide-react";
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

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeIdempotencyKey(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function QuickAddCommissionButton({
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
  const [recipient, setRecipient] = useState(
    projects[0]?.bdaExecutiveName ?? "",
  );
  const [amountInr, setAmountInr] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayIsoDate());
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
    const initialProj =
      projects.find((p) => p.publicId === projectPublicId) ?? projects[0];
    if (initialProj) {
      setProjectPublicId(initialProj.publicId);
      if (!recipient.trim()) {
        setRecipient(initialProj.bdaExecutiveName ?? "");
      }
    }
    setIdempotencyKey(makeIdempotencyKey());
    setOpen(true);
  }

  function handleProjectChange(nextId: string) {
    setProjectPublicId(nextId);
    setFeedback(null);
    const nextProj = projects.find((p) => p.publicId === nextId);
    setRecipient(nextProj?.bdaExecutiveName ?? "");
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!projectPublicId) {
      setFeedback({ type: "error", text: "Please select a project." });
      return;
    }

    const trimmedRecipient = recipient.trim();
    if (!trimmedRecipient) {
      setFeedback({
        type: "error",
        text: "Select or enter the BD executive / member name.",
      });
      return;
    }

    startTransition(async () => {
      const res = await addProjectExpenseAction({
        projectPublicId,
        category: "Commission",
        amountInr,
        expenseDate,
        description: `BD Commission - ${trimmedRecipient}`,
        recipient: trimmedRecipient,
        notes: notes.trim() || null,
        idempotencyKey,
      });

      if (!res.ok || !res.data) {
        setFeedback({
          type: "error",
          text: res.error ?? "Failed to add commission.",
        });
        return;
      }

      const projName = selectedProject?.name ?? "project";
      setFeedback({
        type: "ok",
        text: `Commission of ${formatPaiseToInr(res.data.expense.amountPaise)} for ${trimmedRecipient} added to ${projName} expenses.`,
        projectPublicId,
        projectName: projName,
      });
      setAmountInr("");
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
        <BadgePercent className="h-3.5 w-3.5" />
        Add BD Commission
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add BD Commission"
        description="Assign a BD executive or member commission to a project — it automatically records under that project's expenses."
        size="md"
      >
        {projects.length === 0 ? (
          <div className="space-y-4">
            <Notice tone="info">
              No active projects available yet. Create a project first to add
              commissions.
            </Notice>
            <div className="flex justify-end">
              <Link
                href="/projects"
                onClick={() => setOpen(false)}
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

            <FormField label="Project" htmlFor="comm-project" required>
              <Select
                id="comm-project"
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

            <FormField
              label="BD Executive / Member"
              htmlFor="comm-recipient"
              hint="Auto-fills the project's BD executive if assigned, or select a member / type a name."
              required
            >
              <RecipientSelectInput
                id="comm-recipient"
                value={recipient}
                onChange={setRecipient}
                projectBdaName={selectedProject?.bdaExecutiveName ?? null}
                activeMembers={activeMembers}
                bdaExecutives={bdaExecutives}
                placeholder="Select above or type name"
                disabled={isPending}
              />
            </FormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Amount (INR)" htmlFor="comm-amount" required>
                <Input
                  id="comm-amount"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 5000.00"
                  value={amountInr}
                  onChange={(e) => setAmountInr(e.target.value)}
                  disabled={isPending}
                  required
                />
              </FormField>

              <FormField label="Date" htmlFor="comm-date" required>
                <Input
                  id="comm-date"
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  disabled={isPending}
                  required
                />
              </FormField>
            </div>

            <FormField label="Notes (Optional)" htmlFor="comm-notes">
              <Input
                id="comm-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. 10% commission on initial milestone"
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
                Add Commission
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
