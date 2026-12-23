export const USER_ROLES = ["SUPER_ADMIN", "MEMBER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const CLIENT_TYPES = ["INDIVIDUAL", "BUSINESS"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export const CLIENT_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const PROJECT_STATUSES = [
  "INQUIRY",
  "PLANNING",
  "IN_PROGRESS",
  "ON_HOLD",
  "REVIEW",
  "COMPLETED",
  "CANCELLED",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const CREDENTIAL_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];

export const CREDENTIAL_FIELD_SCOPES = [
  "STANDARD_PASSWORD",
  "RECOVERY",
  "INTERNAL_NOTE",
  "CUSTOM",
] as const;
export type CredentialFieldScope = (typeof CREDENTIAL_FIELD_SCOPES)[number];

export const CREDENTIAL_FIELD_TYPES = [
  "TEXT",
  "SECRET",
  "URL",
  "EMAIL",
  "NUMBER",
] as const;
export type CredentialFieldType = (typeof CREDENTIAL_FIELD_TYPES)[number];

export const PAYMENT_TYPES = [
  "ADVANCE",
  "MILESTONE",
  "PARTIAL",
  "FINAL",
  "OTHER",
] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const PAYMENT_METHODS = [
  "UPI",
  "BANK_TRANSFER",
  "CASH",
  "CARD",
  "CHEQUE",
  "OTHER",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
