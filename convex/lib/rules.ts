/**
 * Pure domain constants, RBAC authorisation policies, date validation,
 * and deterministic idempotency key builders for LendLoop.
 */

export const TOOL_CATEGORIES = [
  "power-tools",
  "garden",
  "kitchen",
  "camping",
  "automotive",
  "other",
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_CATEGORY_LABELS: Record<ToolCategory, string> = {
  "power-tools": "Power Tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  automotive: "Automotive",
  other: "Other",
};

export const TOOL_CONDITIONS = ["new", "good", "fair"] as const;
export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const TOOL_CONDITION_LABELS: Record<ToolCondition, string> = {
  new: "Like New",
  good: "Good",
  fair: "Fair",
};

export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "returned",
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export interface ActorIdentity {
  _id: string;
  role: UserRole;
}

export interface ToolOwnership {
  ownerId: string;
}

export interface LoanOwnership {
  ownerId: string;
  borrowerId: string;
}

export function canEditTool(actor: ActorIdentity, tool: ToolOwnership): boolean {
  return actor._id === tool.ownerId;
}

export function canDeleteTool(actor: ActorIdentity, tool: ToolOwnership): boolean {
  return actor.role === "admin" || actor._id === tool.ownerId;
}

export function canActOnLoanAsOwner(
  actor: ActorIdentity,
  loan: Pick<LoanOwnership, "ownerId">
): boolean {
  return actor._id === loan.ownerId;
}

export function canViewLoan(actor: ActorIdentity, loan: LoanOwnership): boolean {
  return (
    actor.role === "admin" ||
    actor._id === loan.ownerId ||
    actor._id === loan.borrowerId
  );
}

export function canManageTrustedLender(actor: ActorIdentity): boolean {
  return actor.role === "admin";
}

export function canViewAllLoans(actor: ActorIdentity): boolean {
  return actor.role === "admin";
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Checks that `value` is a real calendar date formatted as `YYYY-MM-DD`.
 */
export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Returns today's date in UTC as `YYYY-MM-DD`.
 */
export function getTodayIsoDate(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Validates a borrow request date range.
 */
export function validateDateRange(
  startDate: string,
  endDate: string,
  todayIso: string = getTodayIsoDate()
): { ok: true } | { ok: false; error: string } {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return { ok: false, error: "Start and end dates must use YYYY-MM-DD format." };
  }
  if (startDate < todayIso) {
    return { ok: false, error: "Start date cannot be in the past." };
  }
  if (endDate < startDate) {
    return { ok: false, error: "Return date must be on or after the start date." };
  }
  const days = computeDaysBetween(startDate, endDate);
  if (days > 60) {
    return { ok: false, error: "Borrow window cannot exceed 60 days." };
  }
  return { ok: true };
}

/**
 * Inclusive calendar overlap check between two `YYYY-MM-DD` date spans.
 */
export function dateRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function isLoanOverdue(
  loan: { status: string; endDate: string },
  todayIso: string
): boolean {
  return loan.status === "approved" && loan.endDate < todayIso;
}

export function computeDaysBetween(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00Z`);
  const end = Date.parse(`${endIso}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function computeDaysOverdue(endDate: string, todayIso: string): number {
  const diff = computeDaysBetween(endDate, todayIso);
  return diff > 0 ? diff : 0;
}

/**
 * Deterministic key used so daily overdue reminder retries never duplicate records.
 */
export function buildReminderIdempotencyKey(
  loanId: string,
  todayIso: string
): string {
  return `overdue:${loanId}:${todayIso}`;
}

export function buildRequestEventIdempotencyKey(
  loanId: string,
  eventType: string,
  timestampMs: number
): string {
  return `req:${loanId}:${eventType}:${timestampMs}`;
}
