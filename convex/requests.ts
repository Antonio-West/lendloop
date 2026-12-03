import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireCurrentUser } from "./lib/auth";
import {
  buildRequestEventIdempotencyKey,
  canActOnLoanAsOwner,
  dateRangesOverlap,
  validateDateRange,
} from "./lib/rules";

async function hydrateLoansWithContext(
  ctx: QueryCtx,
  loans: Doc<"borrowRequests">[]
) {
  const toolIds = Array.from(new Set(loans.map((l) => l.toolId)));
  const userIds = Array.from(
    new Set(loans.flatMap((l) => [l.ownerId, l.borrowerId]))
  );

  const [tools, users, eventLists] = await Promise.all([
    Promise.all(toolIds.map((id) => ctx.db.get(id))),
    Promise.all(userIds.map((id) => ctx.db.get(id))),
    Promise.all(
      loans.map((loan) =>
        ctx.db
          .query("automationEvents")
          .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
          .order("desc")
          .take(3)
      )
    ),
  ]);

  const toolMap = new Map(tools.filter(Boolean).map((t) => [t!._id, t!]));
  const userMap = new Map(users.filter(Boolean).map((u) => [u!._id, u!]));

  return loans.map((loan, index) => {
    const tool = toolMap.get(loan.toolId);
    const owner = userMap.get(loan.ownerId);
    const borrower = userMap.get(loan.borrowerId);
    return {
      _id: loan._id,
      toolId: loan.toolId,
      toolName: tool?.name ?? "Removed tool",
      toolCategory: tool?.category ?? "other",
      startDate: loan.startDate,
      endDate: loan.endDate,
      note: loan.note,
      status: loan.status,
      ownerDisplayName: owner?.displayName ?? "Neighbor",
      ownerTrustedLender: owner?.trustedLender ?? false,
      borrowerDisplayName: borrower?.displayName ?? "Neighbor",
      createdAt: loan.createdAt,
      updatedAt: loan.updatedAt,
      returnedAt: loan.returnedAt,
      lastReminderSentAt: loan.lastReminderSentAt,
      reminderCount: loan.reminderCount,
      recentAutomation: eventLists[index].map((ev) => ({
        _id: ev._id,
        eventType: ev.eventType,
        summary: ev.summary,
        status: ev.status,
        createdAt: ev.createdAt,
      })),
    };
  });
}

export const create = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError("Tool not found");
    }
    if (tool.ownerId === currentUser._id) {
      throw new ConvexError("You cannot request to borrow your own tool.");
    }

    const rangeCheck = validateDateRange(args.startDate, args.endDate);
    if (!rangeCheck.ok) {
      throw new ConvexError(rangeCheck.error);
    }

    const existingToolLoans = await ctx.db
      .query("borrowRequests")
      .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
      .collect();

    const conflict = existingToolLoans.find(
      (loan) =>
        loan.status === "approved" &&
        dateRangesOverlap(args.startDate, args.endDate, loan.startDate, loan.endDate)
    );
    if (conflict) {
      throw new ConvexError(
        `This tool is already booked from ${conflict.startDate} to ${conflict.endDate}.`
      );
    }

    const trimmedNote = args.note?.trim().slice(0, 300) || undefined;
    const now = Date.now();

    const loanId = await ctx.db.insert("borrowRequests", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: currentUser._id,
      startDate: args.startDate,
      endDate: args.endDate,
      note: trimmedNote,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      reminderCount: 0,
    });

    await ctx.scheduler.runAfter(0, internal.notifications.dispatchRequestEvent, {
      loanId,
      eventType: "request_created",
      idempotencyKey: buildRequestEventIdempotencyKey(
        loanId,
        "request_created",
        now
      ),
    });

    return loanId;
  },
});

export const decide = mutation({
  args: {
    loanId: v.id("borrowRequests"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError("Borrow request not found");
    }
    if (!canActOnLoanAsOwner(currentUser, loan)) {
      throw new ConvexError("Forbidden: only the tool owner can act on this request");
    }
    if (loan.status !== "pending") {
      throw new ConvexError(`Request is already ${loan.status}.`);
    }

    if (args.decision === "approved") {
      const siblingLoans = await ctx.db
        .query("borrowRequests")
        .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
        .collect();

      const conflict = siblingLoans.find(
        (other) =>
          other._id !== loan._id &&
          other.status === "approved" &&
          dateRangesOverlap(
            loan.startDate,
            loan.endDate,
            other.startDate,
            other.endDate
          )
      );
      if (conflict) {
        throw new ConvexError(
          `Overlaps an approved loan (${conflict.startDate} to ${conflict.endDate}).`
        );
      }

      await ctx.db.patch(loan.toolId, {
        isAvailable: false,
        updatedAt: Date.now(),
      });
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: args.decision,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.notifications.dispatchRequestEvent, {
      loanId: loan._id,
      eventType: "status_changed",
      idempotencyKey: buildRequestEventIdempotencyKey(
        loan._id,
        `status_${args.decision}`,
        now
      ),
    });

    return { loanId: loan._id, status: args.decision };
  },
});

export const markReturned = mutation({
  args: {
    loanId: v.id("borrowRequests"),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError("Loan not found");
    }
    if (!canActOnLoanAsOwner(currentUser, loan)) {
      throw new ConvexError("Forbidden: only the tool owner can mark a loan returned");
    }
    if (loan.status !== "approved") {
      throw new ConvexError("Only approved loans can be marked as returned.");
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "returned",
      returnedAt: now,
      updatedAt: now,
    });

    const otherLoans = await ctx.db
      .query("borrowRequests")
      .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
      .collect();

    const stillCheckedOut = otherLoans.some(
      (other) => other._id !== loan._id && other.status === "approved"
    );
    if (!stillCheckedOut) {
      await ctx.db.patch(loan.toolId, {
        isAvailable: true,
        updatedAt: now,
      });
    }

    await ctx.scheduler.runAfter(0, internal.notifications.dispatchRequestEvent, {
      loanId: loan._id,
      eventType: "status_changed",
      idempotencyKey: buildRequestEventIdempotencyKey(
        loan._id,
        "status_returned",
        now
      ),
    });

    return { loanId: loan._id, status: "returned" as const };
  },
});

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", currentUser._id))
      .order("desc")
      .collect();

    return await hydrateLoansWithContext(ctx, loans);
  },
});

export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("borrowRequests")
      .withIndex("by_owner", (q) => q.eq("ownerId", currentUser._id))
      .order("desc")
      .collect();

    return await hydrateLoansWithContext(ctx, loans);
  },
});

export const listAllAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("borrowRequests").order("desc").collect();
    return await hydrateLoansWithContext(ctx, loans);
  },
});
