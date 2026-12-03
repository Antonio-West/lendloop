import { describe, expect, it } from "vitest";
import {
  MAX_TIMESTAMP_DRIFT_SECONDS,
  buildCanonicalGetMessage,
  signPayload,
  verifySignedRequest,
} from "../convex/lib/hmac";
import {
  buildReminderIdempotencyKey,
  canActOnLoanAsOwner,
  canDeleteTool,
  canEditTool,
  canManageTrustedLender,
  canViewAllLoans,
  canViewLoan,
  computeDaysOverdue,
  dateRangesOverlap,
  isLoanOverdue,
  validateDateRange,
} from "../convex/lib/rules";

const TEST_SECRET = "test-shared-hmac-secret-32-chars-minimum";

describe("HMAC-SHA256 webhook signing and replay protection", () => {
  it("accepts a valid signature inside the timestamp drift window", async () => {
    const nowSec = 1_796_200_000;
    const payload = JSON.stringify({ loanId: "loan_1", status: "approved" });
    const signature = await signPayload(TEST_SECRET, nowSec, payload);

    const result = await verifySignedRequest({
      secret: TEST_SECRET,
      signatureHeader: signature,
      timestampHeader: String(nowSec),
      rawPayload: payload,
      nowSec: nowSec + 45,
    });

    expect(result).toEqual({ ok: true });
  });

  it("verifies canonical GET request messages", async () => {
    const nowSec = 1_796_200_000;
    const canonical = buildCanonicalGetMessage("GET", "/api/n8n/overdue-loans");
    const signature = await signPayload(TEST_SECRET, nowSec, canonical);

    const result = await verifySignedRequest({
      secret: TEST_SECRET,
      signatureHeader: signature,
      timestampHeader: String(nowSec),
      rawPayload: canonical,
      nowSec,
    });

    expect(result.ok).toBe(true);
  });

  it("rejects tampered payloads", async () => {
    const nowSec = 1_796_200_000;
    const original = JSON.stringify({ loanId: "loan_1", status: "pending" });
    const tampered = JSON.stringify({ loanId: "loan_1", status: "approved" });
    const signature = await signPayload(TEST_SECRET, nowSec, original);

    const result = await verifySignedRequest({
      secret: TEST_SECRET,
      signatureHeader: signature,
      timestampHeader: String(nowSec),
      rawPayload: tampered,
      nowSec,
    });

    expect(result).toEqual({ ok: false, reason: "Invalid signature" });
  });

  it("rejects wrong secrets", async () => {
    const nowSec = 1_796_200_000;
    const payload = '{"ok":true}';
    const signature = await signPayload("wrong-secret", nowSec, payload);

    const result = await verifySignedRequest({
      secret: TEST_SECRET,
      signatureHeader: signature,
      timestampHeader: String(nowSec),
      rawPayload: payload,
      nowSec,
    });

    expect(result).toEqual({ ok: false, reason: "Invalid signature" });
  });

  it("rejects stale timestamps outside the 5-minute window", async () => {
    const sentSec = 1_796_200_000;
    const payload = '{"ok":true}';
    const signature = await signPayload(TEST_SECRET, sentSec, payload);

    const result = await verifySignedRequest({
      secret: TEST_SECRET,
      signatureHeader: signature,
      timestampHeader: String(sentSec),
      rawPayload: payload,
      nowSec: sentSec + MAX_TIMESTAMP_DRIFT_SECONDS + 1,
    });

    expect(result).toEqual({
      ok: false,
      reason: "Timestamp outside replay window",
    });
  });

  it("rejects missing or non-numeric headers", async () => {
    const missing = await verifySignedRequest({
      secret: TEST_SECRET,
      signatureHeader: null,
      timestampHeader: "1796200000",
      rawPayload: "{}",
    });
    expect(missing.ok).toBe(false);

    const malformed = await verifySignedRequest({
      secret: TEST_SECRET,
      signatureHeader: "sha256=abcd",
      timestampHeader: "not-a-timestamp",
      rawPayload: "{}",
    });
    expect(malformed).toEqual({ ok: false, reason: "Invalid timestamp header" });
  });
});

describe("Backend RBAC policies", () => {
  const owner = { _id: "user_owner", role: "user" as const };
  const borrower = { _id: "user_borrower", role: "user" as const };
  const bystander = { _id: "user_bystander", role: "user" as const };
  const admin = { _id: "user_admin", role: "admin" as const };

  const tool = { ownerId: "user_owner" };
  const loan = { ownerId: "user_owner", borrowerId: "user_borrower" };

  it("enforces listing edit and delete ownership plus admin override on delete", () => {
    expect(canEditTool(owner, tool)).toBe(true);
    expect(canEditTool(bystander, tool)).toBe(false);
    expect(canEditTool(admin, tool)).toBe(false);

    expect(canDeleteTool(owner, tool)).toBe(true);
    expect(canDeleteTool(bystander, tool)).toBe(false);
    expect(canDeleteTool(admin, tool)).toBe(true);
  });

  it("restricts loan approvals/returns to the tool owner and loan visibility to parties or admin", () => {
    expect(canActOnLoanAsOwner(owner, loan)).toBe(true);
    expect(canActOnLoanAsOwner(borrower, loan)).toBe(false);
    expect(canActOnLoanAsOwner(bystander, loan)).toBe(false);

    expect(canViewLoan(owner, loan)).toBe(true);
    expect(canViewLoan(borrower, loan)).toBe(true);
    expect(canViewLoan(bystander, loan)).toBe(false);
    expect(canViewLoan(admin, loan)).toBe(true);
  });

  it("restricts Trusted Lender badges and platform-wide loan views to admin", () => {
    expect(canManageTrustedLender(owner)).toBe(false);
    expect(canManageTrustedLender(admin)).toBe(true);

    expect(canViewAllLoans(owner)).toBe(false);
    expect(canViewAllLoans(admin)).toBe(true);
  });
});

describe("Borrow dates, overlaps, overdue calculations, and idempotency keys", () => {
  it("validates ISO date ranges cleanly", () => {
    expect(validateDateRange("2026-12-03", "2026-12-05", "2026-12-02")).toEqual({
      ok: true,
    });
    expect(
      validateDateRange("2026-12-01", "2026-12-05", "2026-12-02").ok
    ).toBe(false);
    expect(
      validateDateRange("2026-12-10", "2026-12-05", "2026-12-02").ok
    ).toBe(false);
    expect(
      validateDateRange("2026-02-30", "2026-03-02", "2026-02-01").ok
    ).toBe(false);
  });

  it("detects overlapping approved ranges accurately", () => {
    expect(
      dateRangesOverlap("2026-12-03", "2026-12-06", "2026-12-05", "2026-12-08")
    ).toBe(true);
    expect(
      dateRangesOverlap("2026-12-03", "2026-12-05", "2026-12-06", "2026-12-08")
    ).toBe(false);
  });

  it("identifies overdue approved loans and produces deterministic reminder keys", () => {
    expect(
      isLoanOverdue({ status: "approved", endDate: "2026-11-30" }, "2026-12-02")
    ).toBe(true);
    expect(
      isLoanOverdue({ status: "approved", endDate: "2026-12-02" }, "2026-12-02")
    ).toBe(false);
    expect(
      isLoanOverdue({ status: "returned", endDate: "2026-11-30" }, "2026-12-02")
    ).toBe(false);

    expect(computeDaysOverdue("2026-11-30", "2026-12-02")).toBe(2);
    expect(buildReminderIdempotencyKey("loan_42", "2026-12-02")).toBe(
      "overdue:loan_42:2026-12-02"
    );
  });
});
