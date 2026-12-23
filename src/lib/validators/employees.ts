import { z } from "zod";
import {
  EMPLOYEE_STATUSES,
  PAYMENT_METHODS,
  SALARY_PAYMENT_KINDS,
  type EmployeeStatus,
  type SalaryPaymentKind,
  type SalaryPeriodStatus,
} from "@/lib/constants/enums";
import { isValidCalendarDate, isValidSalaryPeriod } from "@/lib/dates";
import { emptyToNull } from "@/lib/validators/clients";
import {
  inrNonNegativeAmountSchema,
  inrPositiveAmountSchema,
  voidReasonSchema,
} from "@/lib/validators/finance";

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  ACTIVE: "Active",
  ON_LEAVE: "On Leave",
  INACTIVE: "Inactive",
  EXITED: "Exited",
};

export const SALARY_PAYMENT_KIND_LABELS: Record<SalaryPaymentKind, string> = {
  REGULAR: "Regular Salary",
  PARTIAL: "Partial Payment",
  ADVANCE: "Salary Advance",
  BONUS: "Bonus",
  ADJUSTMENT: "Adjustment",
};

export const SALARY_PERIOD_STATUS_LABELS: Record<SalaryPeriodStatus, string> = {
  UNPAID: "Unpaid",
  PARTIALLY_PAID: "Partially Paid",
  PAID: "Paid",
};

const optionalText = (maxLength: number, label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(maxLength, `${label} must be at most ${maxLength} characters.`)
      .nullable(),
  );

const optionalEmail = z.preprocess(
  emptyToNull,
  z
    .string()
    .email("Enter a valid email address.")
    .max(191, "Email must be at most 191 characters.")
    .nullable(),
);

const requiredCalendarDate = (label: string) =>
  z
    .string()
    .trim()
    .refine(isValidCalendarDate, {
      message: `${label} must be a valid calendar date in YYYY-MM-DD format.`,
    });

const optionalCalendarDate = (label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .refine(isValidCalendarDate, {
        message: `${label} must be a valid calendar date in YYYY-MM-DD format.`,
      })
      .nullable(),
  );

const optionalPublicId = (label: string) =>
  z.preprocess(
    emptyToNull,
    z.string().length(26, `Invalid ${label} identifier.`).nullable(),
  );

const optionalNonNegativeInr = z.preprocess(
  emptyToNull,
  inrNonNegativeAmountSchema.nullable(),
);

export const requiredPeriodKeySchema = z
  .string()
  .trim()
  .refine(isValidSalaryPeriod, {
    message: "Salary period must be in YYYY-MM format.",
  });

export const createEmployeeSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120, "Full name must be at most 120 characters."),
    designation: z
      .string()
      .trim()
      .min(2, "Designation must be at least 2 characters.")
      .max(100, "Designation must be at most 100 characters."),
    department: optionalText(80, "Department").optional().default(null),
    linkedUserPublicId: optionalPublicId("user").optional().default(null),
    email: optionalEmail.optional().default(null),
    phone: optionalText(32, "Phone").optional().default(null),
    whatsappNumber: optionalText(32, "WhatsApp number").optional().default(null),
    address: optionalText(2000, "Address").optional().default(null),
    employmentStatus: z.enum(EMPLOYEE_STATUSES).optional().default("ACTIVE"),
    joiningDate: requiredCalendarDate("Joining date"),
    exitDate: optionalCalendarDate("Exit date").optional().default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
    initialMonthlySalaryInr: optionalNonNegativeInr.optional().default(null),
    initialSalaryEffectiveFrom: optionalCalendarDate("Effective date")
      .optional()
      .default(null),
    initialSalaryReason: optionalText(300, "Revision reason")
      .optional()
      .default(null),
  })
  .superRefine((data, ctx) => {
    if (data.exitDate && data.exitDate < data.joiningDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["exitDate"],
        message: "Exit date cannot be earlier than joining date.",
      });
    }
    if (data.employmentStatus === "EXITED" && !data.exitDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["exitDate"],
        message: "Exit date is required when employment status is Exited.",
      });
    }
  });

export const updateEmployeeSchema = z
  .object({
    employeePublicId: z.string().length(26, "Invalid employee identifier."),
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120, "Full name must be at most 120 characters."),
    designation: z
      .string()
      .trim()
      .min(2, "Designation must be at least 2 characters.")
      .max(100, "Designation must be at most 100 characters."),
    department: optionalText(80, "Department").optional().default(null),
    linkedUserPublicId: optionalPublicId("user").optional().default(null),
    email: optionalEmail.optional().default(null),
    phone: optionalText(32, "Phone").optional().default(null),
    whatsappNumber: optionalText(32, "WhatsApp number").optional().default(null),
    address: optionalText(2000, "Address").optional().default(null),
    employmentStatus: z.enum(EMPLOYEE_STATUSES),
    joiningDate: requiredCalendarDate("Joining date"),
    exitDate: optionalCalendarDate("Exit date").optional().default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
  })
  .superRefine((data, ctx) => {
    if (data.exitDate && data.exitDate < data.joiningDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["exitDate"],
        message: "Exit date cannot be earlier than joining date.",
      });
    }
    if (data.employmentStatus === "EXITED" && !data.exitDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["exitDate"],
        message: "Exit date is required when employment status is Exited.",
      });
    }
  });

export const createSalaryRevisionSchema = z.object({
  employeePublicId: z.string().length(26, "Invalid employee identifier."),
  monthlySalaryInr: inrNonNegativeAmountSchema,
  effectiveFrom: requiredCalendarDate("Effective-from date"),
  revisionReason: z
    .string()
    .trim()
    .min(3, "Revision reason must be at least 3 characters.")
    .max(300, "Revision reason must be at most 300 characters."),
});

export const generateSalaryPeriodsSchema = z.object({
  periodKey: requiredPeriodKeySchema,
  employeePublicId: optionalPublicId("employee").optional().default(null),
});

export const updateSalaryPeriodSchema = z
  .object({
    salaryPeriodPublicId: z
      .string()
      .length(26, "Invalid salary period identifier."),
    grossSalaryInr: inrNonNegativeAmountSchema,
    grossAdjustmentReason: optionalText(300, "Gross adjustment reason")
      .optional()
      .default(null),
    deductionsInr: inrNonNegativeAmountSchema,
    deductionReason: optionalText(300, "Deduction reason")
      .optional()
      .default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
  })
  .superRefine((data, ctx) => {
    const dedNum = Number(data.deductionsInr.trim());
    if (Number.isFinite(dedNum) && dedNum > 0 && !data.deductionReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["deductionReason"],
        message: "Provide a deduction reason when deductions are greater than ₹0.00.",
      });
    }
  });

export const createSalaryPaymentSchema = z
  .object({
    employeePublicId: z.string().length(26, "Invalid employee identifier."),
    salaryPeriodPublicId: optionalPublicId("salary period")
      .optional()
      .default(null),
    periodKey: requiredPeriodKeySchema,
    paymentKind: z.enum(SALARY_PAYMENT_KINDS, {
      message: "Select a valid salary payment kind.",
    }),
    amountInr: inrPositiveAmountSchema,
    paymentDate: requiredCalendarDate("Payment date"),
    paymentMethod: z.enum(PAYMENT_METHODS, {
      message: "Select a valid payment method.",
    }),
    accountPublicId: z.string().length(26, "Select a valid account."),
    referenceNumber: optionalText(120, "Reference number")
      .optional()
      .default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
  })
  .superRefine((data, ctx) => {
    const requiresPeriod =
      data.paymentKind === "REGULAR" ||
      data.paymentKind === "PARTIAL" ||
      data.paymentKind === "ADJUSTMENT";
    if (requiresPeriod && !data.salaryPeriodPublicId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["salaryPeriodPublicId"],
        message:
          "Select or generate the employee's monthly salary period before recording this payout.",
      });
    }
  });

export const voidSalaryPaymentSchema = z.object({
  employeePublicId: z.string().length(26, "Invalid employee identifier."),
  paymentPublicId: z.string().length(26, "Invalid salary payment identifier."),
  voidReason: voidReasonSchema,
});

export const employeeListFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  status: z
    .union([z.literal("ALL"), z.enum(EMPLOYEE_STATUSES)])
    .optional()
    .default("ALL"),
  linked: z.enum(["ALL", "LINKED", "UNLINKED"]).optional().default("ALL"),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;
export type CreateSalaryRevisionInput = z.infer<
  typeof createSalaryRevisionSchema
>;
export type GenerateSalaryPeriodsInput = z.infer<
  typeof generateSalaryPeriodsSchema
>;
export type UpdateSalaryPeriodInput = z.infer<typeof updateSalaryPeriodSchema>;
export type CreateSalaryPaymentInput = z.infer<
  typeof createSalaryPaymentSchema
>;
export type VoidSalaryPaymentInput = z.infer<typeof voidSalaryPaymentSchema>;
export type EmployeeListFilterInput = z.infer<typeof employeeListFilterSchema>;
