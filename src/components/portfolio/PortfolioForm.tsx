"use client";

import { useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Plus, ShieldAlert, Sparkles, X } from "lucide-react";
import { slugify } from "@/lib/validators/portfolio";
import {
  createPortfolioProjectAction,
  updatePortfolioProjectAction,
} from "@/server/actions/portfolio";
import type {
  PortfolioDetailDto,
  ProjectPrefillOptionDto,
} from "@/server/queries/portfolio";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { ComboboxInput } from "@/components/ui/ComboboxInput";
import { FormField, Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

const INDUSTRY_PRESETS = [
  "E-Commerce & Retail",
  "Healthcare & Clinics",
  "Hospitality & Salons",
  "Real Estate",
  "Education & EdTech",
  "Professional Services",
  "Restaurants & Food",
  "SaaS & Technology",
];

function TagListEditor({
  id,
  label,
  hint,
  items,
  onChange,
  placeholder,
  error,
}: {
  id: string;
  label: string;
  hint: string;
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  error?: string;
}) {
  const [draft, setDraft] = useState("");

  function addItem() {
    const trimmed = draft.trim().slice(0, 40);
    if (!trimmed) return;
    if (items.length >= 12) return;
    if (items.some((x) => x.toLowerCase() === trimmed.toLowerCase())) {
      setDraft("");
      return;
    }
    onChange([...items, trimmed]);
    setDraft("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addItem();
    }
  }

  return (
    <FormField label={label} htmlFor={id} hint={hint} error={error}>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          maxLength={40}
          disabled={items.length >= 12}
        />
        <Button
          type="button"
          variant="secondary"
          onClick={addItem}
          disabled={!draft.trim() || items.length >= 12}
        >
          <Plus className="h-4 w-4" />
          Add
        </Button>
      </div>
      {items.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((item) => (
            <Badge key={item} tone="neutral" className="pr-1.5">
              <span>{item}</span>
              <button
                type="button"
                onClick={() => onChange(items.filter((x) => x !== item))}
                className="ml-1 rounded-full p-0.5 text-text-muted hover:bg-bg-canvas hover:text-text-primary cursor-pointer"
                aria-label={`Remove ${item}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </FormField>
  );
}

export function PortfolioForm({
  mode,
  initialEntry,
  projectOptions = [],
  lockedProjectPrefill,
  industrySuggestions = [],
  onSuccessRedirect,
  onCancel,
}: {
  mode: "create" | "edit";
  initialEntry?: PortfolioDetailDto;
  projectOptions?: ProjectPrefillOptionDto[];
  lockedProjectPrefill?: ProjectPrefillOptionDto | null;
  industrySuggestions?: string[];
  onSuccessRedirect?: string;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [selectedProjectPublicId, setSelectedProjectPublicId] = useState<string>(
    lockedProjectPrefill?.publicId ?? "",
  );
  const [title, setTitle] = useState(initialEntry?.title ?? "");
  const [slug, setSlug] = useState(initialEntry?.slug ?? "");
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(
    Boolean(initialEntry?.slug),
  );
  const [tagline, setTagline] = useState(initialEntry?.tagline ?? "");
  const [summary, setSummary] = useState(initialEntry?.summary ?? "");
  const [industry, setIndustry] = useState(initialEntry?.industry ?? "");
  const [publicClientLabel, setPublicClientLabel] = useState(
    initialEntry?.publicClientLabel ?? "",
  );
  const [services, setServices] = useState<string[]>(
    initialEntry?.services ?? [],
  );
  const [technologies, setTechnologies] = useState<string[]>(
    initialEntry?.technologies ?? [],
  );
  const [projectUrl, setProjectUrl] = useState(initialEntry?.projectUrl ?? "");
  const [completedOn, setCompletedOn] = useState(
    initialEntry?.completedOn ?? "",
  );
  const [isFeatured, setIsFeatured] = useState(
    initialEntry?.isFeatured ?? false,
  );

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const isSlugLocked = mode === "edit" && Boolean(initialEntry?.publishedAt);
  const mergedIndustries = Array.from(
    new Set([...industrySuggestions, ...INDUSTRY_PRESETS]),
  );

  const activePrefillSource: ProjectPrefillOptionDto | null =
    lockedProjectPrefill ??
    projectOptions.find((p) => p.publicId === selectedProjectPublicId) ??
    null;

  function handleTitleChange(next: string) {
    setTitle(next);
    if (!slugManuallyEdited && !isSlugLocked) {
      setSlug(slugify(next));
    }
  }

  function handlePrefillFromProject() {
    if (!activePrefillSource) return;
    if (!title.trim()) {
      handleTitleChange(activePrefillSource.name);
    }
    if (!industry.trim() && activePrefillSource.projectType) {
      setIndustry(activePrefillSource.projectType);
    }
    if (!summary.trim() && activePrefillSource.description) {
      setSummary(activePrefillSource.description);
    }
    if (
      !projectUrl.trim() &&
      activePrefillSource.websiteUrl?.startsWith("https://")
    ) {
      setProjectUrl(activePrefillSource.websiteUrl);
    }
    if (!completedOn && activePrefillSource.actualCompletionDate) {
      setCompletedOn(activePrefillSource.actualCompletionDate);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    startTransition(async () => {
      if (mode === "create") {
        const res = await createPortfolioProjectAction({
          projectPublicId: selectedProjectPublicId || undefined,
          title,
          slug: slug.trim() || undefined,
          tagline,
          summary,
          industry,
          publicClientLabel,
          services,
          technologies,
          projectUrl,
          completedOn,
          isFeatured,
        });
        if (!res.ok) {
          setError(res.error ?? "Could not create portfolio entry.");
          if (res.fieldErrors) setFieldErrors(res.fieldErrors);
          return;
        }
        router.push(
          onSuccessRedirect ?? `/portfolio/${res.data!.publicId}`,
        );
        router.refresh();
      } else if (initialEntry) {
        const res = await updatePortfolioProjectAction({
          portfolioPublicId: initialEntry.publicId,
          title,
          slug: isSlugLocked ? initialEntry.slug : slug.trim() || undefined,
          tagline,
          summary,
          industry,
          publicClientLabel,
          services,
          technologies,
          projectUrl,
          completedOn,
          isFeatured,
        });
        if (!res.ok) {
          setError(res.error ?? "Could not update portfolio entry.");
          if (res.fieldErrors) setFieldErrors(res.fieldErrors);
          return;
        }
        if (onCancel) {
          onCancel();
        }
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3 text-xs text-status-warning">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">Public-facing snapshot only</p>
          <p className="mt-0.5 opacity-90">
            Everything entered here is intended for public showcase once
            approved &amp; published. Never include private client contacts,
            contract pricing, internal notes, or credentials.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-status-danger/40 bg-status-danger-bg px-4 py-3 text-xs text-status-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {mode === "create" &&
        (lockedProjectPrefill || projectOptions.length > 0) && (
          <Card>
            <CardHeader>
              <CardTitle>Internal Project Association (Optional)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {lockedProjectPrefill ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-text-secondary">
                    Linking to{" "}
                    <span className="font-mono font-semibold text-text-primary">
                      {lockedProjectPrefill.projectCode}
                    </span>{" "}
                    — {lockedProjectPrefill.name}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handlePrefillFromProject}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Prefill public-safe fields
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <FormField
                      label="Link to Internal Project"
                      htmlFor="pf-project-link"
                      hint="Optional. Only public-safe fields are copied when you click Prefill."
                    >
                      <Select
                        id="pf-project-link"
                        value={selectedProjectPublicId}
                        onChange={(e) =>
                          setSelectedProjectPublicId(e.target.value)
                        }
                      >
                        <option value="">Standalone (no project link)</option>
                        {projectOptions.map((p) => (
                          <option key={p.publicId} value={p.publicId}>
                            {p.projectCode} — {p.name} ({p.status})
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  </div>
                  {activePrefillSource && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={handlePrefillFromProject}
                    >
                      <Sparkles className="h-4 w-4" />
                      Prefill public-safe fields
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

      <Card>
        <CardHeader>
          <CardTitle>Public Showcase Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Project Title"
              htmlFor="pf-title"
              required
              error={fieldErrors.title}
            >
              <Input
                id="pf-title"
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="e.g. Aura Wellness Booking Platform"
                maxLength={120}
                required
              />
            </FormField>

            <FormField
              label="URL Slug"
              htmlFor="pf-slug"
              hint={
                isSlugLocked
                  ? "Locked after first publish to preserve shared links."
                  : "Lowercase letters, numbers, and hyphens."
              }
              error={fieldErrors.slug}
            >
              <Input
                id="pf-slug"
                value={slug}
                onChange={(e) => {
                  setSlugManuallyEdited(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                placeholder="aura-wellness-platform"
                maxLength={120}
                disabled={isSlugLocked}
              />
            </FormField>
          </div>

          <FormField
            label="Short Tagline"
            htmlFor="pf-tagline"
            hint="Optional one-liner for cards and WhatsApp previews (max 160 chars)."
            error={fieldErrors.tagline}
          >
            <Input
              id="pf-tagline"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Modern online booking and service catalog for a boutique wellness brand."
              maxLength={160}
            />
          </FormField>

          <FormField
            label="Public Summary"
            htmlFor="pf-summary"
            required
            hint="Describe the problem solved and work delivered for prospective clients (min 20 chars)."
            error={fieldErrors.summary}
          >
            <Textarea
              id="pf-summary"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={5}
              maxLength={2000}
              required
              placeholder="Write a clear, public-safe overview of the website, key features delivered, and outcomes..."
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Industry / Category"
              htmlFor="pf-industry"
              error={fieldErrors.industry}
            >
              <ComboboxInput
                id="pf-industry"
                value={industry}
                onChange={setIndustry}
                suggestions={mergedIndustries}
                placeholder="e.g. Healthcare & Clinics"
              />
            </FormField>

            <FormField
              label="Public Client Label"
              htmlFor="pf-client-label"
              hint="Manual only (e.g. 'A Mumbai retail brand'). Leave blank to keep anonymous."
              error={fieldErrors.publicClientLabel}
            >
              <Input
                id="pf-client-label"
                value={publicClientLabel}
                onChange={(e) => setPublicClientLabel(e.target.value)}
                placeholder="Optional public display name"
                maxLength={160}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Live Project URL"
              htmlFor="pf-url"
              hint="Public https:// URL only."
              error={fieldErrors.projectUrl}
            >
              <Input
                id="pf-url"
                type="url"
                value={projectUrl}
                onChange={(e) => setProjectUrl(e.target.value)}
                placeholder="https://example.com"
                maxLength={512}
              />
            </FormField>

            <FormField
              label="Completion Date"
              htmlFor="pf-completed-on"
              error={fieldErrors.completedOn}
            >
              <Input
                id="pf-completed-on"
                type="date"
                value={completedOn}
                onChange={(e) => setCompletedOn(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TagListEditor
              id="pf-services"
              label="Services Provided"
              hint="Press Enter or comma to add (max 12)."
              items={services}
              onChange={setServices}
              placeholder="e.g. UI/UX Design, Next.js Build"
              error={fieldErrors.services}
            />
            <TagListEditor
              id="pf-tech"
              label="Technologies Used"
              hint="Press Enter or comma to add (max 12)."
              items={technologies}
              onChange={setTechnologies}
              placeholder="e.g. Next.js, Tailwind CSS, TiDB"
              error={fieldErrors.technologies}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border-subtle bg-bg-canvas/50 px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              checked={isFeatured}
              onChange={(e) => setIsFeatured(e.target.checked)}
              className="h-4 w-4 rounded border-border-strong accent-brand-primary"
            />
            <span>
              <span className="font-medium text-text-primary">
                Mark as Featured Project
              </span>
              <span className="block text-xs text-text-muted">
                Featured entries appear first in the portfolio gallery.
              </span>
            </span>
          </label>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            disabled={isPending}
          >
            Cancel
          </Button>
        )}
        <Button type="submit" loading={isPending}>
          {mode === "create" ? "Save as Draft" : "Save Draft Changes"}
        </Button>
      </div>
    </form>
  );
}
