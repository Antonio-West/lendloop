import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import {
  automationEventTypeValidator,
  automationStatusValidator,
} from "./schema";
import {
  buildReminderIdempotencyKey,
  computeDaysOverdue,
  getTodayIsoDate,
  isLoanOverdue,
} from "./lib/rules";

/**
 * Returns minimal data needed by Workflow 1 (request notification).
 * Follows data minimisation: sends only names, tool title, dates, and status.
 */
export const getRequestNotificationContext = internalQuery({
  args: {
    loanId: v.id("borrowRequests"),
  },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) return null;

    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);

    const recipient = loan.status === "pending" ? owner : borrower;
    const actor = loan.status === "pending" ? borrower : owner;

    return {
      loanId: loan._id,
      toolName: tool?.name ?? "Tool",
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientName: recipient?.displayName ?? "Neighbor",
      recipientEmail: recipient?.contactEmail ?? null,
      actorName: actor?.displayName ?? "Neighbor",
    };
  },
});

/**
 * Returns overdue approved loans that have not yet been reminded today.
 */
export const getOverdueLoansForN8n = internalQuery({
  args: {
    todayIso: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const today = args.todayIso ?? getTodayIsoDate();
    const approvedLoans = await ctx.db
      .query("borrowRequests")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();

    const overdue = approvedLoans.filter((loan) => isLoanOverdue(loan, today));
    const results = [];

    for (const loan of overdue) {
      const idempotencyKey = buildReminderIdempotencyKey(loan._id, today);
      const existing = await ctx.db
        .query("automationEvents")
        .withIndex("by_idempotency_key", (q) =>
          q.eq("idempotencyKey", idempotencyKey)
        )
        .unique();

      if (existing && existing.status === "sent") {
        continue;
      }

      const [tool, borrower] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
      ]);

      results.push({
        loanId: loan._id,
        toolName: tool?.name ?? "Tool",
        endDate: loan.endDate,
        daysOverdue: computeDaysOverdue(loan.endDate, today),
        borrowerName: borrower?.displayName ?? "Neighbor",
        borrowerEmail: borrower?.contactEmail ?? null,
        idempotencyKey,
      });
    }

    return { today, loans: results };
  },
});

/**
 * Idempotent write-back endpoint handler for n8n overdue reminder acknowledgements.
 */
export const recordReminderAck = internalMutation({
  args: {
    loanId: v.id("borrowRequests"),
    idempotencyKey: v.string(),
    summary: v.string(),
    status: automationStatusValidator,
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (existing) {
      return { duplicate: true, eventId: existing._id };
    }

    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("Referenced loan not found");
    }

    const now = Date.now();
    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      loanId: args.loanId,
      eventType: "overdue_reminder_sent",
      summary: args.summary.slice(0, 200),
      status: args.status,
      createdAt: now,
    });

    if (args.status === "sent") {
      await ctx.db.patch(args.loanId, {
        lastReminderSentAt: now,
        reminderCount: loan.reminderCount + 1,
        updatedAt: now,
      });
    }

    return { duplicate: false, eventId };
  },
});

/**
 * Idempotently records outbound webhook attempts and n8n error reports.
 */
export const recordAutomationEvent = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.optional(v.id("borrowRequests")),
    eventType: automationEventTypeValidator,
    summary: v.string(),
    status: automationStatusValidator,
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (existing) {
      return { duplicate: true, eventId: existing._id };
    }

    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      loanId: args.loanId,
      eventType: args.eventType,
      summary: args.summary.slice(0, 240),
      status: args.status,
      createdAt: Date.now(),
    });

    return { duplicate: false, eventId };
  },
});
