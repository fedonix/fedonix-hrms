export const BUSINESS_TIMEZONE = "Asia/Kolkata";

const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Returns today's pure calendar date (YYYY-MM-DD) in Asia/Kolkata business time.
 */
export function getCurrentBusinessDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/**
 * Returns the 4-digit business year in Asia/Kolkata time (used for yearly project codes).
 */
export function getCurrentBusinessYear(now: Date = new Date()): number {
  return Number.parseInt(getCurrentBusinessDate(now).slice(0, 4), 10);
}

/**
 * Strictly validates a real YYYY-MM-DD Gregorian calendar date (e.g. rejects 2026-02-31).
 */
export function isValidCalendarDate(value: string): boolean {
  const match = CALENDAR_DATE_REGEX.exec(value);
  if (!match) return false;

  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Adds a signed integer number of days to a valid YYYY-MM-DD calendar date.
 */
export function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns (toDate - fromDate) in whole calendar days.
 */
export function diffCalendarDays(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split("-").map((n) => Number.parseInt(n, 10));
  const [ty, tm, td] = toDate.split("-").map((n) => Number.parseInt(n, 10));
  const fromMs = Date.UTC(fy!, fm! - 1, fd!);
  const toMs = Date.UTC(ty!, tm! - 1, td!);
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Formats an ISO UTC timestamp in Asia/Kolkata (IST) display format.
 */
export function formatIstDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: BUSINESS_TIMEZONE,
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Formats a pure YYYY-MM-DD calendar date without timezone shift.
 */
export function formatCalendarDate(dateStr: string | null | undefined): string {
  if (!dateStr || !isValidCalendarDate(dateStr)) return "—";
  const [y, m, d] = dateStr.split("-").map((n) => Number.parseInt(n, 10));
  const utcDate = new Date(Date.UTC(y!, m! - 1, d!));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(utcDate);
}

const SALARY_PERIOD_REGEX = /^(\d{4})-(\d{2})$/;

/**
 * Strictly validates a YYYY-MM payroll/reporting period string (years 1900-2100, months 01-12).
 */
export function isValidSalaryPeriod(periodKey: string): boolean {
  const match = SALARY_PERIOD_REGEX.exec(periodKey);
  if (!match) return false;
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  return year >= 1900 && year <= 2100 && month >= 1 && month <= 12;
}

/**
 * Returns the current business month (YYYY-MM) in Asia/Kolkata time.
 */
export function getCurrentBusinessMonth(now: Date = new Date()): string {
  return getCurrentBusinessDate(now).slice(0, 7);
}

/**
 * Parses a validated YYYY-MM string into numeric { year, month }.
 */
export function parseSalaryPeriod(periodKey: string): {
  year: number;
  month: number;
} {
  if (!isValidSalaryPeriod(periodKey)) {
    throw new Error(`Invalid salary period "${periodKey}". Expected YYYY-MM.`);
  }
  const [y, m] = periodKey.split("-");
  return {
    year: Number.parseInt(y!, 10),
    month: Number.parseInt(m!, 10),
  };
}

/**
 * Formats (year, month) into canonical YYYY-MM.
 */
export function formatPeriodKey(year: number, month: number): string {
  const key = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
  if (!isValidSalaryPeriod(key)) {
    throw new Error(`Invalid period components: ${year}-${month}`);
  }
  return key;
}

/**
 * Adds a signed integer number of months to a valid YYYY-MM period key.
 */
export function addMonthsToPeriod(
  periodKey: string,
  deltaMonths: number,
): string {
  const { year, month } = parseSalaryPeriod(periodKey);
  const dt = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return formatPeriodKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1);
}

/**
 * Returns inclusive { startDate, endDate } (YYYY-MM-DD) for a YYYY-MM period.
 */
export function getMonthDateRange(periodKey: string): {
  startDate: string;
  endDate: string;
} {
  const { year, month } = parseSalaryPeriod(periodKey);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ym = formatPeriodKey(year, month);
  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

/**
 * Approved Decision 5 — Salary revision effective payroll month rule:
 * - Salary revisions take effect from the 1st of a month.
 * - Mid-month revision dates (day > 01) apply starting the following month (no pro-rata).
 * - Initial joining salary (isInitialJoiningRevision = true) applies starting in the joining month.
 */
export function getEffectivePayrollPeriodForRevision(
  effectiveFromDate: string,
  isInitialJoiningRevision = false,
): string {
  if (!isValidCalendarDate(effectiveFromDate)) {
    throw new Error(`Invalid calendar date "${effectiveFromDate}".`);
  }
  const periodKey = effectiveFromDate.slice(0, 7);
  const day = Number.parseInt(effectiveFromDate.slice(8, 10), 10);
  if (day === 1 || isInitialJoiningRevision) {
    return periodKey;
  }
  return addMonthsToPeriod(periodKey, 1);
}

/**
 * Formats a YYYY-MM period string for human display (e.g. "2026-12" -> "Dec 2026").
 */
export function formatSalaryPeriod(
  periodKey: string | null | undefined,
): string {
  if (!periodKey || !isValidSalaryPeriod(periodKey)) return "—";
  const { year, month } = parseSalaryPeriod(periodKey);
  const utcDate = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(utcDate);
}
