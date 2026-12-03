import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import {
  IDEMPOTENCY_HEADER,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  signPayload,
} from "./lib/hmac";

const MAX_RETRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Sends a signed, minimal borrow-request webhook to n8n with exponential retries.
 * Logs outcome in `automationEvents` so failures are visible in the UI.
 */
export const dispatchRequestEvent = internalAction({
  args: {
    loanId: v.id("borrowRequests"),
    eventType: v.union(
      v.literal("request_created"),
      v.literal("status_changed")
    ),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const context = await ctx.runQuery(
      internal.automation.getRequestNotificationContext,
      { loanId: args.loanId }
    );
    if (!context) {
      return;
    }

    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;

    if (!webhookUrl || !secret) {
      await ctx.runMutation(internal.automation.recordAutomationEvent, {
        idempotencyKey: args.idempotencyKey,
        loanId: args.loanId,
        eventType: args.eventType,
        summary: `Webhook skipped for ${context.status} (n8n env not configured)`,
        status: "skipped",
      });
      return;
    }

    const bodyPayload = JSON.stringify({
      eventType: args.eventType,
      idempotencyKey: args.idempotencyKey,
      loanId: context.loanId,
      toolName: context.toolName,
      status: context.status,
      startDate: context.startDate,
      endDate: context.endDate,
      recipientName: context.recipientName,
      recipientEmail: context.recipientEmail,
      actorName: context.actorName,
    });

    let lastError = "Unknown webhook delivery error";

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const timestampSec = Math.floor(Date.now() / 1000);
        const signature = await signPayload(secret, timestampSec, bodyPayload);

        const response = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [TIMESTAMP_HEADER]: String(timestampSec),
            [SIGNATURE_HEADER]: signature,
            [IDEMPOTENCY_HEADER]: args.idempotencyKey,
          },
          body: bodyPayload,
        });

        if (response.ok) {
          await ctx.runMutation(internal.automation.recordAutomationEvent, {
            idempotencyKey: args.idempotencyKey,
            loanId: args.loanId,
            eventType: args.eventType,
            summary: `Notification dispatched for "${context.status}"`,
            status: "sent",
          });
          return;
        }

        lastError = `HTTP ${response.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Network error";
      }

      if (attempt < MAX_RETRIES) {
        await sleep(attempt * 750);
      }
    }

    await ctx.runMutation(internal.automation.recordAutomationEvent, {
      idempotencyKey: args.idempotencyKey,
      loanId: args.loanId,
      eventType: args.eventType,
      summary: `Notification failed after ${MAX_RETRIES} retries (${lastError})`,
      status: "failed",
    });
  },
});
