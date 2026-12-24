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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { FormField, Input } from "@/components/ui/Input";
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

export function DashboardCommissionCard({
  projects,
  activeMembers,
  bdaExecutives,
}: {
  projects: QuickProjectOptionDto[];
  activeMembers: ActiveMemberOptionDto[];
  bdaExecutives: string[];
}) {
  const router = useRouter();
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
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BadgePercent className="h-4 w-4 text-brand-accent" />
          Quick Add BD Commission
        </CardTitle>
        <CardDescription>
          Assign a BD executive or member commission to a project in one go — it
          automatically records under that project&apos;s expenses.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {projects.length === 0 ? (
          <p className="text-xs text-text-muted">
            No projects available yet. Create a project first to add
            commissions.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {feedback && (
              <Notice tone={feedback.type}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{feedback.text}</span>
                  {feedback.type === "ok" && feedback.projectPublicId && (
                    <Link
                      href={`/projects/${feedback.projectPublicId}`}
                      className="font-medium underline"
                    >
                      View {feedback.projectName}
                    </Link>
                  )}
                </div>
              </Notice>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start">
              <div className="md:col-span-4">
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
                        {p.bdaExecutiveName
                          ? ` (BD: ${p.bdaExecutiveName})`
                          : ""}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <div className="md:col-span-4">
                <FormField
                  label="BD Executive / Member"
                  htmlFor="comm-recipient"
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
              </div>

              <div className="md:col-span-2">
                <FormField label="Amount (INR)" htmlFor="comm-amount" required>
                  <Input
                    id="comm-amount"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 5000"
                    value={amountInr}
                    onChange={(e) => setAmountInr(e.target.value)}
                    disabled={isPending}
                    required
                  />
                </FormField>
              </div>

              <div className="md:col-span-2">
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
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex-1 max-w-md">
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
              </div>
              <Button type="submit" loading={isPending}>
                <Plus className="h-3.5 w-3.5" />
                Add Commission
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
