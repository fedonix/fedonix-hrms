"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  MessageCircle,
  RefreshCw,
  Share2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { PortfolioShareTemplate } from "@/lib/constants/enums";
import { PORTFOLIO_MAX_SHARE_ITEMS } from "@/lib/constants/enums";
import { formatIstDateTime } from "@/lib/dates";
import { buildWaMeUrl, buildWhatsappMessage } from "@/lib/whatsapp";
import {
  createPortfolioShareAction,
  regeneratePortfolioShareAction,
  revokePortfolioShareAction,
} from "@/server/actions/portfolio-shares";
import type {
  PortfolioShareListItemDto,
  ShareablePortfolioItemDto,
} from "@/server/queries/portfolio-shares";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField, Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

export function WhatsappShareGeneratorClient({
  publishedItems,
  shares,
  initialSelectedPublicId,
  senderDisplayName,
}: {
  publishedItems: ShareablePortfolioItemDto[];
  shares: PortfolioShareListItemDto[];
  initialSelectedPublicId?: string;
  senderDisplayName: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const validInitial =
    initialSelectedPublicId &&
    publishedItems.some((p) => p.publicId === initialSelectedPublicId)
      ? [initialSelectedPublicId]
      : [];

  const [selectedIds, setSelectedIds] = useState<string[]>(validInitial);
  const [template, setTemplate] = useState<PortfolioShareTemplate>("SHORT");
  const [label, setLabel] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<string>("30");
  const [recipientName, setRecipientName] = useState("");
  const [recipientNumber, setRecipientNumber] = useState("");

  const [generatedShareUrl, setGeneratedShareUrl] = useState<string | null>(
    null,
  );
  const [customMessage, setCustomMessage] = useState<string | null>(null);
  const [copiedWhat, setCopiedWhat] = useState<"msg" | "link" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] =
    useState<PortfolioShareListItemDto | null>(null);
  const [regenTarget, setRegenTarget] =
    useState<PortfolioShareListItemDto | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const selectedItems = useMemo(
    () =>
      selectedIds
        .map((id) => publishedItems.find((p) => p.publicId === id))
        .filter((p): p is ShareablePortfolioItemDto => Boolean(p)),
    [selectedIds, publishedItems],
  );

  const previewUrl = generatedShareUrl ?? "https://…/s/<generated-link>";
  const autoMessage = useMemo(() => {
    if (selectedItems.length === 0) return "";
    return buildWhatsappMessage({
      items: selectedItems.map((item) => ({
        title: item.title,
        tagline: item.tagline,
        services: item.services,
        projectUrl: item.projectUrl,
      })),
      shareUrl: previewUrl,
      template,
      recipientName: recipientName.trim() || undefined,
      senderName: senderDisplayName,
    });
  }, [
    selectedItems,
    previewUrl,
    template,
    recipientName,
    senderDisplayName,
  ]);

  const activeMessage = customMessage ?? autoMessage;
  const waMeHref = useMemo(() => {
    if (!generatedShareUrl || !activeMessage) return null;
    return buildWaMeUrl(activeMessage, recipientNumber.trim() || undefined);
  }, [generatedShareUrl, activeMessage, recipientNumber]);

  function toggleItem(publicId: string) {
    setError(null);
    setGeneratedShareUrl(null);
    setCustomMessage(null);
    setSelectedIds((prev) => {
      if (prev.includes(publicId)) {
        return prev.filter((id) => id !== publicId);
      }
      if (prev.length >= PORTFOLIO_MAX_SHARE_ITEMS) {
        setError(
          `You can select at most ${PORTFOLIO_MAX_SHARE_ITEMS} projects per share.`,
        );
        return prev;
      }
      return [...prev, publicId];
    });
  }

  function handleGenerate() {
    setError(null);
    setNotice(null);
    if (selectedIds.length === 0) {
      setError("Select at least one published project.");
      return;
    }

    startTransition(async () => {
      const res = await createPortfolioShareAction({
        portfolioPublicIds: selectedIds,
        label: label.trim() || undefined,
        messageTemplate: template,
        expiresInDays:
          expiresInDays === "NEVER" ? undefined : Number(expiresInDays),
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Could not generate share link.");
        return;
      }
      setGeneratedShareUrl(res.data.shareUrl);
      setCustomMessage(null);
      setNotice(
        "Share link generated. Save or copy it now — raw share URLs are only shown once.",
      );
      router.refresh();
    });
  }

  async function copyText(text: string, kind: "msg" | "link") {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhat(kind);
      setTimeout(() => setCopiedWhat(null), 2000);
    } catch {
      setError("Clipboard copy failed. Please copy the text manually.");
    }
  }

  async function handleWebShare() {
    if (!generatedShareUrl) return;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "FEDONIX Selected Work",
          text: activeMessage,
          url: generatedShareUrl,
        });
      } catch {
        // User cancelled native share sheet; ignore.
      }
    } else {
      await copyText(activeMessage, "msg");
      setNotice(
        "Web Share is not supported in this browser — message copied to clipboard instead.",
      );
    }
  }

  function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await revokePortfolioShareAction({
        sharePublicId: revokeTarget.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Could not revoke share link.");
        return;
      }
      setRevokeTarget(null);
      setNotice("Share link revoked. It now returns 404.");
      router.refresh();
    });
  }

  function handleConfirmRegenerate() {
    if (!regenTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await regeneratePortfolioShareAction({
        sharePublicId: regenTarget.publicId,
      });
      if (!res.ok || !res.data) {
        setDialogError(res.error ?? "Could not regenerate share link.");
        return;
      }
      setRegenTarget(null);
      setGeneratedShareUrl(res.data.shareUrl);
      setCustomMessage(null);
      setNotice(
        "New share link generated and loaded above. The previous link is now invalid.",
      );
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="WhatsApp Portfolio Generator"
        description="Select published & approved portfolio projects to generate a private-safe showcase link and a ready-to-send WhatsApp message."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Portfolio", href: "/portfolio" },
          { label: "WhatsApp Generator" },
        ]}
        badge={
          <Badge tone="brand">
            <MessageCircle className="h-3 w-3" />
            {selectedIds.length} Selected
          </Badge>
        }
        actions={
          <Link href="/portfolio">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Portfolio
            </Button>
          </Link>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-status-danger/40 bg-status-danger-bg px-4 py-3 text-xs text-status-danger"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-status-positive/40 bg-status-positive-bg px-4 py-3 text-xs text-status-positive"
        >
          {notice}
        </div>
      )}

      {publishedItems.length === 0 ? (
        <EmptyState
          icon={<MessageCircle className="h-6 w-6" />}
          title="No published portfolio projects available"
          description="Only Published and client-approved portfolio entries can be shared via WhatsApp."
          action={
            <Link href="/portfolio">
              <Button variant="secondary">Manage Portfolio Entries</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: selection & options */}
          <div className="space-y-6 lg:col-span-7">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>
                    1. Select Published Projects ({selectedIds.length}/
                    {PORTFOLIO_MAX_SHARE_ITEMS})
                  </CardTitle>
                  {selectedIds.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelectedIds([]);
                        setGeneratedShareUrl(null);
                      }}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {publishedItems.map((item) => {
                  const checked = selectedIds.includes(item.publicId);
                  return (
                    <label
                      key={item.publicId}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${
                        checked
                          ? "border-brand-primary bg-brand-muted/30"
                          : "border-border-subtle bg-bg-canvas/40 hover:border-border-strong"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(item.publicId)}
                        className="h-4 w-4 shrink-0 accent-brand-primary"
                      />
                      <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-border-subtle bg-bg-elevated">
                        {item.coverImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.coverImageUrl}
                            alt={item.coverImageAlt ?? item.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-text-muted">
                            <ImageIcon className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-text-primary">
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-text-muted">
                          {item.industry ?? "Portfolio"} · /{item.slug}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>2. Message Format &amp; Link Settings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField label="Message Format" htmlFor="wa-template">
                    <Select
                      id="wa-template"
                      value={template}
                      onChange={(e) => {
                        setTemplate(e.target.value as PortfolioShareTemplate);
                        setCustomMessage(null);
                      }}
                    >
                      <option value="SHORT">
                        Short (brief intro + link)
                      </option>
                      <option value="DETAILED">
                        Detailed (titles, descriptions &amp; links)
                      </option>
                    </Select>
                  </FormField>

                  <FormField label="Link Expiry" htmlFor="wa-expiry">
                    <Select
                      id="wa-expiry"
                      value={expiresInDays}
                      onChange={(e) => setExpiresInDays(e.target.value)}
                    >
                      <option value="7">7 days</option>
                      <option value="14">14 days</option>
                      <option value="30">30 days</option>
                      <option value="90">90 days</option>
                      <option value="NEVER">No expiry</option>
                    </Select>
                  </FormField>
                </div>

                <FormField
                  label="Internal Share Label (optional)"
                  htmlFor="wa-label"
                  hint="For internal share management only; never shown publicly."
                >
                  <Input
                    id="wa-label"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Prospect – Salon Website"
                    maxLength={120}
                  />
                </FormField>

                <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-4 sm:grid-cols-2">
                  <FormField
                    label="Greeting Name (optional, browser-only)"
                    htmlFor="wa-recipient-name"
                    hint="Never stored on the server."
                  >
                    <Input
                      id="wa-recipient-name"
                      value={recipientName}
                      onChange={(e) => {
                        setRecipientName(e.target.value);
                        setCustomMessage(null);
                      }}
                      placeholder="e.g. Priya"
                      maxLength={40}
                    />
                  </FormField>

                  <FormField
                    label="WhatsApp Number (optional, browser-only)"
                    htmlFor="wa-recipient-number"
                    hint="Include country code (e.g. +919876543210). Never saved."
                  >
                    <Input
                      id="wa-recipient-number"
                      value={recipientNumber}
                      onChange={(e) => setRecipientNumber(e.target.value)}
                      placeholder="+91 98765 43210"
                      maxLength={24}
                    />
                  </FormField>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="button"
                    onClick={handleGenerate}
                    loading={isPending}
                    disabled={selectedIds.length === 0}
                  >
                    <Link2 className="h-4 w-4" />
                    Generate Share Link &amp; Message
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right: live preview & share actions */}
          <div className="space-y-6 lg:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle>3. Message Preview &amp; Share</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-start gap-2 rounded-xl border border-status-warning/40 bg-status-warning-bg p-3 text-xs text-status-warning">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Anyone with the generated link can view the selected
                    published projects. Opening WhatsApp only prefills the
                    message — you review and send it yourself.
                  </span>
                </div>

                {generatedShareUrl && (
                  <div className="space-y-1.5 rounded-xl border border-status-positive/40 bg-status-positive-bg/50 p-3 text-xs">
                    <p className="font-semibold text-status-positive">
                      Generated Share URL (shown once):
                    </p>
                    <div className="flex items-center gap-2">
                      <Input
                        readOnly
                        value={generatedShareUrl}
                        className="font-mono text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => copyText(generatedShareUrl, "link")}
                      >
                        {copiedWhat === "link" ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                <FormField
                  label="WhatsApp Message"
                  htmlFor="wa-message-preview"
                >
                  <Textarea
                    id="wa-message-preview"
                    rows={10}
                    value={activeMessage}
                    onChange={(e) => setCustomMessage(e.target.value)}
                    placeholder="Select at least one published project to preview the WhatsApp message..."
                    disabled={selectedItems.length === 0}
                  />
                </FormField>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!activeMessage}
                    onClick={() => copyText(activeMessage, "msg")}
                  >
                    {copiedWhat === "msg" ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedWhat === "msg" ? "Copied" : "Copy Message"}
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!generatedShareUrl}
                    onClick={handleWebShare}
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Share…
                  </Button>

                  {waMeHref ? (
                    <a
                      href={waMeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-brand-primary/80 bg-brand-primary px-3 text-xs font-medium text-white transition-colors hover:bg-brand-hover"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open WhatsApp
                    </a>
                  ) : (
                    <Button type="button" size="sm" disabled>
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open WhatsApp
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Share management table */}
      <Card>
        <CardHeader>
          <CardTitle>Existing Share Links ({shares.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {shares.length === 0 ? (
            <p className="text-xs text-text-muted">
              No share links created yet.
            </p>
          ) : (
            <div className="space-y-3">
              {shares.map((s) => {
                const isRevoked = Boolean(s.revokedAt);
                const isExpired = !isRevoked && s.isExpired;
                return (
                  <div
                    key={s.publicId}
                    className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg-canvas/40 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-text-primary">
                          {s.label ?? "Untitled Share"}
                        </span>
                        {isRevoked ? (
                          <Badge tone="danger">Revoked</Badge>
                        ) : isExpired ? (
                          <Badge tone="warning">Expired</Badge>
                        ) : (
                          <Badge tone="positive">Active</Badge>
                        )}
                        <Badge tone="neutral">{s.messageTemplate}</Badge>
                      </div>
                      <p className="text-xs text-text-muted">
                        Projects: {s.items.map((i) => i.title).join(", ")}
                      </p>
                      <p className="text-[11px] text-text-muted">
                        Created {formatIstDateTime(s.createdAt)}
                        {s.createdBy ? ` by @${s.createdBy.username}` : ""}
                        {s.expiresAt
                          ? ` · Expires ${formatIstDateTime(s.expiresAt)}`
                          : " · No expiry"}
                      </p>
                    </div>

                    {!isRevoked && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setDialogError(null);
                            setRegenTarget(s);
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Regenerate
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setDialogError(null);
                            setRevokeTarget(s);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revoke
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
        title="Revoke Share Link"
        confirmLabel="Revoke Link"
        confirmVariant="danger"
        loading={isPending}
        error={dialogError}
        description="Revoking this share link immediately makes its public URL return 404. This cannot be undone."
      />

      <ConfirmDialog
        open={Boolean(regenTarget)}
        onClose={() => setRegenTarget(null)}
        onConfirm={handleConfirmRegenerate}
        title="Regenerate Share Link"
        confirmLabel="Regenerate Link"
        confirmVariant="primary"
        loading={isPending}
        error={dialogError}
        description="Regenerating creates a new secret token and immediately invalidates the old share link."
      />
    </div>
  );
}
