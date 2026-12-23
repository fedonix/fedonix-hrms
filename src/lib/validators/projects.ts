import { z } from "zod";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/constants/enums";
import { isValidCalendarDate } from "@/lib/dates";
import { tryParseInrToPaise } from "@/lib/money";
import { emptyToNull } from "@/lib/validators/clients";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  INQUIRY: "Inquiry",
  PLANNING: "Planning",
  IN_PROGRESS: "In Progress",
  ON_HOLD: "On Hold",
  REVIEW: "Review",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const ARCHIVABLE_PROJECT_STATUSES: readonly ProjectStatus[] = [
  "COMPLETED",
  "CANCELLED",
];

export const SUGGESTED_PROJECT_TYPES = [
  "Business Website",
  "E-commerce",
  "Web Application",
  "Mobile App",
  "Landing Page",
  "Branding & UI/UX",
  "SEO & Digital Marketing",
  "Maintenance & Support",
  "Custom Software",
] as const;

export const SUGGESTED_ASSIGNMENT_ROLES = [
  "Lead",
  "Full-Stack",
  "Frontend",
  "Backend",
  "Designer",
  "QA",
  "Project Manager",
] as const;

export function canArchiveProjectStatus(status: ProjectStatus): boolean {
  return status === "COMPLETED" || status === "CANCELLED";
}

/**
 * Pure helper implementing the approved Completion Date Automation rules:
 * 1. Transitioning into COMPLETED when completion date is null -> auto-populates current business date (IST).
 * 2. Preserves an existing completion date unless explicitly edited.
 * 3. Never overwrites a manually provided completion date.
 * 4. Reopening a COMPLETED project preserves its previous completion date unless explicitly edited.
 * 5. Returning to COMPLETED populates only if completion date is still null.
 */
export function resolveActualCompletionDate(params: {
  mode: "CREATE" | "EDIT" | "STATUS_TRANSITION";
  currentStatus: ProjectStatus | null;
  nextStatus: ProjectStatus;
  existingCompletionDate: string | null;
  requestedCompletionDate?: string | null;
  currentBusinessDate: string;
}): string | null {
  const {
    mode,
    currentStatus,
    nextStatus,
    existingCompletionDate,
    requestedCompletionDate,
    currentBusinessDate,
  } = params;

  if (mode === "CREATE") {
    if (requestedCompletionDate) return requestedCompletionDate;
    return nextStatus === "COMPLETED" ? currentBusinessDate : null;
  }

  if (mode === "STATUS_TRANSITION") {
    if (nextStatus === "COMPLETED" && existingCompletionDate === null) {
      return currentBusinessDate;
    }
    return existingCompletionDate;
  }

  // mode === "EDIT"
  // User explicitly supplied a non-null date -> never overwrite manually entered date.
  if (requestedCompletionDate) {
    return requestedCompletionDate;
  }

  // requestedCompletionDate is null (either left blank or explicitly cleared):
  // If transitioning into COMPLETED from a non-COMPLETED status and there was no date, auto-populate.
  if (nextStatus === "COMPLETED" && currentStatus !== "COMPLETED") {
    return currentBusinessDate;
  }

  // Otherwise respect explicit edit (including clearing when already COMPLETED or in non-COMPLETED status).
  return null;
}

const optionalProjectText = (maxLength: number, label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(maxLength, `${label} must be at most ${maxLength} characters.`)
      .nullable(),
  );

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

const optionalWebsiteUrl = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(512, "Website URL must be at most 512 characters.")
    .refine(
      (val) => {
        try {
          const parsed = new URL(val);
          return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          return false;
        }
      },
      {
        message: "Website URL must be a valid http:// or https:// URL.",
      },
    )
    .nullable(),
);

export const teamMemberAssignmentSchema = z.object({
  userPublicId: z.string().length(26, "Invalid team member identifier."),
  assignmentRole: optionalProjectText(80, "Assignment role"),
});

const teamAssignmentsListSchema = z
  .array(teamMemberAssignmentSchema)
  .max(50, "Too many team assignments.")
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    for (const [idx, item] of items.entries()) {
      if (seen.has(item.userPublicId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [idx, "userPublicId"],
          message: "Duplicate team member assignment is not allowed.",
        });
      }
      seen.add(item.userPublicId);
    }
  });

function validateProjectDates(
  data: {
    startDate: string | null;
    expectedDeliveryDate: string | null;
    actualCompletionDate: string | null;
  },
  ctx: z.RefinementCtx,
) {
  if (
    data.startDate &&
    data.expectedDeliveryDate &&
    data.expectedDeliveryDate < data.startDate
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expectedDeliveryDate"],
      message: "Expected delivery date cannot precede the start date.",
    });
  }

  if (
    data.startDate &&
    data.actualCompletionDate &&
    data.actualCompletionDate < data.startDate
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["actualCompletionDate"],
      message: "Actual completion date cannot precede the start date.",
    });
  }
}

const optionalContractAmountInr = z
  .preprocess(
    (val) => (val === undefined ? undefined : emptyToNull(val)),
    z
      .string()
      .trim()
      .superRefine((val, ctx) => {
        const parsed = tryParseInrToPaise(val, { allowZero: true });
        if (!parsed.ok) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: parsed.error,
          });
        }
      })
      .nullable(),
  )
  .optional();

const projectBaseFieldsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Project name must be at least 2 characters.")
    .max(160, "Project name must be at most 160 characters."),
  clientPublicId: z.string().length(26, "Please select a valid client."),
  projectType: optionalProjectText(100, "Project type"),
  description: optionalProjectText(10000, "Description"),
  websiteUrl: optionalWebsiteUrl,
  status: z.enum(PROJECT_STATUSES).default("INQUIRY"),
  contractAmountInr: optionalContractAmountInr,
  startDate: optionalCalendarDate("Start date"),
  expectedDeliveryDate: optionalCalendarDate("Expected delivery date"),
  actualCompletionDate: optionalCalendarDate("Actual completion date"),
  internalNotes: optionalProjectText(10000, "Internal notes"),
});

export const createProjectSchema = projectBaseFieldsSchema
  .extend({
    assignments: teamAssignmentsListSchema.optional().default([]),
  })
  .superRefine(validateProjectDates);

export const updateProjectSchema = projectBaseFieldsSchema
  .extend({
    projectPublicId: z.string().length(26, "Invalid project identifier."),
  })
  .superRefine(validateProjectDates);

export const updateProjectStatusSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  status: z.enum(PROJECT_STATUSES),
});

export const updateProjectNotesSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  internalNotes: optionalProjectText(10000, "Internal notes"),
});

export const updateProjectTeamSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  assignments: teamAssignmentsListSchema,
});

export const projectIdActionSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
});

export const PROJECT_ARCHIVE_FILTERS = ["ACTIVE", "ARCHIVED", "ALL"] as const;
export type ProjectArchiveFilter = (typeof PROJECT_ARCHIVE_FILTERS)[number];

export const projectListFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  status: z
    .union([z.literal("ALL"), z.enum(PROJECT_STATUSES)])
    .optional()
    .default("ALL"),
  archive: z.enum(PROJECT_ARCHIVE_FILTERS).optional().default("ACTIVE"),
  clientPublicId: z.string().trim().max(26).optional().default(""),
  assigneePublicId: z.string().trim().max(26).optional().default(""),
  projectType: z.string().trim().max(100).optional().default(""),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(50).optional().default(20),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type ProjectListFilterInput = z.infer<typeof projectListFilterSchema>;
export type TeamMemberAssignmentInput = z.infer<typeof teamMemberAssignmentSchema>;
