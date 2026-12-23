"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { formatCalendarDate, formatIstDateTime } from "@/lib/dates";
import {
  HANDOVER_STATUS_LABELS,
  HANDOVER_TRAINING_LABELS,
} from "@/lib/validators/handovers";
import type { HandoverPrintSummaryDto } from "@/server/queries/handovers";
import { Button } from "@/components/ui/Button";

export function HandoverPrintClient({
  summary,
  projectPublicId,
}: {
  summary: HandoverPrintSummaryDto;
  projectPublicId: string;
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-6 bg-white p-6 text-slate-900 sm:p-10 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 print:hidden">
        <Link href={`/projects/${projectPublicId}/handover`}>
          <Button type="button" variant="secondary" size="sm">
            <ArrowLeft className="h-4 w-4" />
            Back to Handover
          </Button>
        </Link>
        <Button type="button" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          Print / Save PDF
        </Button>
      </div>

      <header className="border-b border-slate-300 pb-4">
        <div className="inline-flex items-center gap-3 rounded-lg bg-[#0d111e] px-3.5 py-2 text-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/fedonix-logo-dark.png"
            alt="FEDONIX logo"
            width={977}
            height={755}
            className="h-7 w-auto shrink-0 object-contain"
          />
          <span className="text-xs font-bold uppercase tracking-[0.2em] text-violet-300">
            FEDONIX – Business Solutions
          </span>
        </div>
        <h1 className="mt-3 text-2xl font-bold">
          Project Handover Summary — {summary.projectName}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Project Code: <span className="font-mono">{summary.projectCode}</span>{" "}
          · Client: {summary.clientDisplayName} · Status:{" "}
          {HANDOVER_STATUS_LABELS[summary.status]}
        </p>
        {summary.completedAt && (
          <p className="mt-1 text-xs text-slate-500">
            Completed {formatIstDateTime(summary.completedAt)}
            {summary.completedByName ? ` by ${summary.completedByName}` : ""}
          </p>
        )}
      </header>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 p-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Hosting &amp; Deployment
          </h2>
          <p className="mt-2 text-sm font-medium">
            Provider: {summary.hostingProvider ?? "—"}
          </p>
          {summary.websiteUrl && (
            <p className="mt-1 text-xs text-slate-600">
              URL: {summary.websiteUrl}
            </p>
          )}
          {summary.hostingNotes && (
            <p className="mt-2 whitespace-pre-line text-xs text-slate-700">
              {summary.hostingNotes}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 p-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Domain &amp; DNS
          </h2>
          <p className="mt-2 text-sm font-medium">
            Domain: {summary.domainName ?? "—"}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Registrar: {summary.domainRegistrar ?? "—"}
            {summary.domainExpiresOn
              ? ` · Expires ${formatCalendarDate(summary.domainExpiresOn)}`
              : ""}
          </p>
          {summary.dnsNotes && (
            <p className="mt-2 whitespace-pre-line text-xs text-slate-700">
              {summary.dnsNotes}
            </p>
          )}
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 p-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Training &amp; Documentation
        </h2>
        <p className="mt-2 text-sm">
          Status: {HANDOVER_TRAINING_LABELS[summary.trainingStatus]}
          {summary.trainingDate
            ? ` · Date: ${formatCalendarDate(summary.trainingDate)}`
            : ""}
          {summary.trainerName ? ` · Trainer: ${summary.trainerName}` : ""}
        </p>
        {summary.trainingNotes && (
          <p className="mt-2 whitespace-pre-line text-xs text-slate-700">
            {summary.trainingNotes}
          </p>
        )}
      </section>

      {summary.deliverables.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Deliverables
          </h2>
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {summary.deliverables.map((d, idx) => (
              <li key={idx} className="p-3 text-xs">
                <p className="font-semibold">{d.title}</p>
                {d.description && (
                  <p className="mt-0.5 text-slate-600">{d.description}</p>
                )}
                {d.linkUrl && (
                  <p className="mt-0.5 text-violet-700">{d.linkUrl}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.credentialReferences.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Credential References (Secrets Stored Separately in Vault)
          </h2>
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {summary.credentialReferences.map((c, idx) => (
              <li key={idx} className="p-3 text-xs">
                <span className="font-mono font-semibold">
                  {c.credentialCode}
                </span>{" "}
                — {c.name} ({c.platform}
                {c.category ? ` · ${c.category}` : ""})
                {c.loginUrl ? ` · Login: ${c.loginUrl}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.checklist.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Checklist
          </h2>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs">
            {summary.checklist.map((item, idx) => (
              <li key={idx} className="flex items-center gap-2">
                <span>{item.isDone ? "[x]" : "[ ]"}</span>
                <span>{item.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.clientAcceptanceNote && (
        <section className="rounded-lg border border-slate-200 p-4 text-xs">
          <p className="font-semibold">Client Acceptance</p>
          <p className="mt-1 text-slate-700">{summary.clientAcceptanceNote}</p>
          {summary.clientAcceptedOn && (
            <p className="mt-0.5 text-slate-500">
              Accepted on {formatCalendarDate(summary.clientAcceptedOn)}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
