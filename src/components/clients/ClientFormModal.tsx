"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2, User } from "lucide-react";
import type { ClientType } from "@/db/schema";
import { SUGGESTED_BUSINESS_TYPES } from "@/lib/validators/clients";
import {
  createClientAction,
  updateClientAction,
} from "@/server/actions/clients";
import { Button } from "@/components/ui/Button";
import { ComboboxInput } from "@/components/ui/ComboboxInput";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Textarea";

export interface EditableClientData {
  publicId: string;
  clientCode: string;
  clientType: ClientType;
  displayName: string;
  contactPerson: string | null;
  businessName: string | null;
  businessType: string | null;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  address: string | null;
  notes: string | null;
}

export function ClientFormModal({
  open,
  onClose,
  mode,
  initialClient,
  businessTypeSuggestions,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  mode: "create" | "edit";
  initialClient?: EditableClientData | null;
  businessTypeSuggestions: string[];
  onSuccess?: (result: { publicId: string; clientCode: string }) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === "edit" && initialClient
          ? `Edit Client · ${initialClient.clientCode}`
          : "Add New Client"
      }
      description="Supports both businesses and individual clients. Only the primary display name is required."
      size="lg"
    >
      {open && (
        <ClientFormBody
          key={`${mode}-${initialClient?.publicId ?? "new"}`}
          onClose={onClose}
          mode={mode}
          initialClient={initialClient}
          businessTypeSuggestions={businessTypeSuggestions}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function ClientFormBody({
  onClose,
  mode,
  initialClient,
  businessTypeSuggestions,
  onSuccess,
}: {
  onClose: () => void;
  mode: "create" | "edit";
  initialClient?: EditableClientData | null;
  businessTypeSuggestions: string[];
  onSuccess?: (result: { publicId: string; clientCode: string }) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [clientType, setClientType] = useState<ClientType>(
    mode === "edit" && initialClient ? initialClient.clientType : "BUSINESS",
  );
  const [displayName, setDisplayName] = useState(
    mode === "edit" && initialClient ? initialClient.displayName : "",
  );
  const [contactPerson, setContactPerson] = useState(
    mode === "edit" && initialClient ? (initialClient.contactPerson ?? "") : "",
  );
  const [businessName, setBusinessName] = useState(
    mode === "edit" && initialClient ? (initialClient.businessName ?? "") : "",
  );
  const [businessType, setBusinessType] = useState(
    mode === "edit" && initialClient ? (initialClient.businessType ?? "") : "",
  );
  const [email, setEmail] = useState(
    mode === "edit" && initialClient ? (initialClient.email ?? "") : "",
  );
  const [phone, setPhone] = useState(
    mode === "edit" && initialClient ? (initialClient.phone ?? "") : "",
  );
  const [whatsappNumber, setWhatsappNumber] = useState(
    mode === "edit" && initialClient
      ? (initialClient.whatsappNumber ?? "")
      : "",
  );
  const [address, setAddress] = useState(
    mode === "edit" && initialClient ? (initialClient.address ?? "") : "",
  );
  const [notes, setNotes] = useState(
    mode === "edit" && initialClient ? (initialClient.notes ?? "") : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const combinedSuggestions = [
    ...businessTypeSuggestions,
    ...SUGGESTED_BUSINESS_TYPES,
  ];

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const payload = {
      clientType,
      displayName,
      contactPerson,
      businessName,
      businessType,
      email,
      phone,
      whatsappNumber,
      address,
      notes,
    };

    startTransition(async () => {
      const res =
        mode === "edit" && initialClient
          ? await updateClientAction({
              ...payload,
              clientPublicId: initialClient.publicId,
            })
          : await createClientAction(payload);

      if (!res.ok) {
        setError(res.error ?? "Unable to save client.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      onClose();
      router.refresh();
      if (res.data && onSuccess) {
        onSuccess(res.data);
      }
    });
  }

  return (
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
          >
            {error}
          </div>
        )}

        {/* Client Type Segmented Selector */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-text-secondary">
            Client Category
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setClientType("BUSINESS")}
              className={`flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                clientType === "BUSINESS"
                  ? "border-brand-primary/60 bg-brand-muted text-text-primary"
                  : "border-border-subtle bg-bg-input text-text-muted hover:border-border-strong hover:text-text-primary"
              }`}
            >
              <Building2 className="h-4 w-4 text-brand-accent" />
              Business / Company
            </button>
            <button
              type="button"
              onClick={() => setClientType("INDIVIDUAL")}
              className={`flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                clientType === "INDIVIDUAL"
                  ? "border-brand-primary/60 bg-brand-muted text-text-primary"
                  : "border-border-subtle bg-bg-input text-text-muted hover:border-border-strong hover:text-text-primary"
              }`}
            >
              <User className="h-4 w-4 text-brand-accent" />
              Individual Client
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label={
              clientType === "BUSINESS"
                ? "Client / Company Display Name"
                : "Client Full Name"
            }
            htmlFor="client-display-name"
            required
            error={fieldErrors.displayName}
          >
            <Input
              id="client-display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={
                clientType === "BUSINESS"
                  ? "e.g. Kaveri Silks"
                  : "e.g. Arjun Nair"
              }
              required
              maxLength={160}
            />
          </FormField>

          <FormField
            label="Contact Person"
            htmlFor="client-contact-person"
            hint="Optional primary point of contact."
            error={fieldErrors.contactPerson}
          >
            <Input
              id="client-contact-person"
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
              placeholder="e.g. Meera Nair"
              maxLength={120}
            />
          </FormField>

          <FormField
            label="Business / Legal Name"
            htmlFor="client-business-name"
            hint="Optional registered or trade name."
            error={fieldErrors.businessName}
          >
            <Input
              id="client-business-name"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Kaveri Silks Pvt Ltd"
              maxLength={160}
            />
          </FormField>

          <FormField
            label="Business Type / Industry"
            htmlFor="client-business-type"
            hint="Choose a suggestion or type any custom value."
            error={fieldErrors.businessType}
          >
            <ComboboxInput
              id="client-business-type"
              value={businessType}
              onChange={setBusinessType}
              suggestions={combinedSuggestions}
              placeholder="e.g. Retail & Apparel, SaaS, Freelancer"
            />
          </FormField>

          <FormField
            label="Email"
            htmlFor="client-email"
            error={fieldErrors.email}
          >
            <Input
              id="client-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="client@example.com"
              maxLength={191}
            />
          </FormField>

          <FormField
            label="Phone Number"
            htmlFor="client-phone"
            error={fieldErrors.phone}
          >
            <Input
              id="client-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              maxLength={32}
            />
          </FormField>

          <FormField
            label="WhatsApp Number"
            htmlFor="client-whatsapp"
            hint="Include country code for one-click WhatsApp links."
            error={fieldErrors.whatsappNumber}
          >
            <div className="space-y-1.5">
              <Input
                id="client-whatsapp"
                type="tel"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="+91 98765 43210"
                maxLength={32}
              />
              {phone.trim().length > 0 && whatsappNumber !== phone && (
                <button
                  type="button"
                  onClick={() => setWhatsappNumber(phone)}
                  className="text-[11px] font-medium text-brand-accent hover:underline cursor-pointer"
                >
                  Copy from phone number
                </button>
              )}
            </div>
          </FormField>
        </div>

        <FormField
          label="Address"
          htmlFor="client-address"
          error={fieldErrors.address}
        >
          <Textarea
            id="client-address"
            rows={2}
            className="min-h-16"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, city, state, postal code"
            maxLength={2000}
          />
        </FormField>

        <FormField
          label="Internal Notes"
          htmlFor="client-notes"
          hint="Internal communication preferences, referral context, or account notes."
          error={fieldErrors.notes}
        >
          <Textarea
            id="client-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes for the FEDONIX team..."
            maxLength={5000}
          />
        </FormField>

        <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            {mode === "edit" ? "Save Client Changes" : "Create Client"}
          </Button>
        </div>
      </form>
  );
}
