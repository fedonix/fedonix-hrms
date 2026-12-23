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

// Phase 5 — Company Finance, Cash/Bank Accounts, Employees & Salaries
export const FINANCIAL_ACCOUNT_TYPES = ["BANK", "CASH", "UPI"] as const;
export type FinancialAccountType = (typeof FINANCIAL_ACCOUNT_TYPES)[number];

export const FINANCIAL_ACCOUNT_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type FinancialAccountStatus = (typeof FINANCIAL_ACCOUNT_STATUSES)[number];

export const LEDGER_ENTRY_DIRECTIONS = ["INFLOW", "OUTFLOW"] as const;
export type LedgerEntryDirection = (typeof LEDGER_ENTRY_DIRECTIONS)[number];

export const LEDGER_SOURCE_TYPES = [
  "OPENING_BALANCE",
  "OPENING_BALANCE_ADJUSTMENT",
  "PROJECT_PAYMENT",
  "PROJECT_EXPENSE",
  "COMPANY_EXPENSE",
  "OTHER_INCOME",
  "SALARY_PAYMENT",
  "ACCOUNT_TRANSFER",
  "CLIENT_REFUND",
  "LEDGER_ADJUSTMENT",
] as const;
export type LedgerSourceType = (typeof LEDGER_SOURCE_TYPES)[number];

export const LEDGER_ENTRY_ROLES = [
  "PRIMARY",
  "REVERSAL",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "TRANSFER_REVERSAL_IN",
  "TRANSFER_REVERSAL_OUT",
] as const;
export type LedgerEntryRole = (typeof LEDGER_ENTRY_ROLES)[number];

export const OTHER_INCOME_TYPES = [
  "SERVICE_INCOME",
  "VENDOR_REFUND",
  "COMMISSION",
  "INTEREST",
  "OTHER_RECEIPT",
] as const;
export type OtherIncomeType = (typeof OTHER_INCOME_TYPES)[number];

export const EMPLOYEE_STATUSES = [
  "ACTIVE",
  "ON_LEAVE",
  "INACTIVE",
  "EXITED",
] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export const SALARY_PAYMENT_KINDS = [
  "REGULAR",
  "PARTIAL",
  "ADVANCE",
  "BONUS",
  "ADJUSTMENT",
] as const;
export type SalaryPaymentKind = (typeof SALARY_PAYMENT_KINDS)[number];

export const SALARY_PERIOD_STATUSES = [
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
] as const;
export type SalaryPeriodStatus = (typeof SALARY_PERIOD_STATUSES)[number];

// Phase 6 — Receipt & Attachment Management
export const ATTACHMENT_TRANSACTION_TYPES = [
  "PROJECT_PAYMENT",
  "PROJECT_EXPENSE",
  "COMPANY_EXPENSE",
  "OTHER_INCOME",
  "SALARY_PAYMENT",
] as const;
export type AttachmentTransactionType =
  (typeof ATTACHMENT_TRANSACTION_TYPES)[number];

export const ATTACHMENT_RESOURCE_TYPES = ["image", "raw"] as const;
export type AttachmentResourceType = (typeof ATTACHMENT_RESOURCE_TYPES)[number];

export const ATTACHMENT_STATUSES = [
  "ACTIVE",
  "DELETING",
  "DELETE_FAILED",
  "DELETED",
] as const;
export type AttachmentStatus = (typeof ATTACHMENT_STATUSES)[number];

export const ALLOWED_RECEIPT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AllowedReceiptMimeType =
  (typeof ALLOWED_RECEIPT_MIME_TYPES)[number];

export const ALLOWED_RECEIPT_FORMATS = [
  "pdf",
  "jpg",
  "jpeg",
  "png",
  "webp",
] as const;
export type AllowedReceiptFormat = (typeof ALLOWED_RECEIPT_FORMATS)[number];

export const DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

// Phase 7 — Website Portfolio, WhatsApp Sharing & Handovers
export const PORTFOLIO_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type PortfolioStatus = (typeof PORTFOLIO_STATUSES)[number];

export const PORTFOLIO_SHARE_TEMPLATES = ["SHORT", "DETAILED"] as const;
export type PortfolioShareTemplate = (typeof PORTFOLIO_SHARE_TEMPLATES)[number];

export const HANDOVER_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "READY_FOR_HANDOVER",
  "COMPLETED",
] as const;
export type HandoverStatus = (typeof HANDOVER_STATUSES)[number];

export const HANDOVER_TRAINING_STATUSES = [
  "NOT_REQUIRED",
  "PENDING",
  "SCHEDULED",
  "COMPLETED",
] as const;
export type HandoverTrainingStatus = (typeof HANDOVER_TRAINING_STATUSES)[number];

export const HANDOVER_ITEM_TYPES = [
  "CHECKLIST",
  "DELIVERABLE",
  "CREDENTIAL_REFERENCE",
  "PENDING_TASK",
] as const;
export type HandoverItemType = (typeof HANDOVER_ITEM_TYPES)[number];

export const PORTFOLIO_MAX_IMAGES_PER_ENTRY = 12;
export const PORTFOLIO_MAX_SHARE_ITEMS = 8;
