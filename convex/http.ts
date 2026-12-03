import { httpRouter } from "convex/server";
import { z } from "zod";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  buildCanonicalGetMessage,
  verifySignedRequest,
} from "./lib/hmac";

const http = httpRouter();

const reminderAckSchema = z.object({
  loanId: z.string().min(1),
  idempotencyKey: z.string().min(4).max(160),
  summary: z.string().min(1).max(200),
  status: z.enum(["sent", "failed", "skipped"]),
});

const workflowErrorSchema = z.object({
  workflowName: z.string().min(1).max(120),
  executionId: z.string().min(1).max(120),
  nodeName: z.string().max(120).optional(),
  errorMessage: z.string().min(1).max(240),
  loanId: z.string().min(1).optional(),
  idempotencyKey: z.string().min(4).max(160),
});

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

http.route({
  path: "/api/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const pathname = new URL(request.url).pathname;
    const canonical = buildCanonicalGetMessage("GET", pathname);

    const verification = await verifySignedRequest({
      secret: process.env.LENDLOOP_WEBHOOK_SECRET,
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      rawPayload: canonical,
    });

    if (!verification.ok) {
      return jsonResponse({ error: verification.reason }, 401);
    }

    const result = await ctx.runQuery(internal.automation.getOverdueLoansForN8n, {});
    return jsonResponse(
      {
        today: result.today,
        count: result.loans.length,
        loans: result.loans,
      },
      200
    );
  }),
});

http.route({
  path: "/api/n8n/reminder-ack",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const verification = await verifySignedRequest({
      secret: process.env.LENDLOOP_WEBHOOK_SECRET,
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      rawPayload: rawBody,
    });

    if (!verification.ok) {
      return jsonResponse({ error: verification.reason }, 401);
    }

    let parsed: z.infer<typeof reminderAckSchema>;
    try {
      parsed = reminderAckSchema.parse(JSON.parse(rawBody));
    } catch {
      return jsonResponse({ error: "Invalid reminder acknowledgement payload" }, 400);
    }

    try {
      const result = await ctx.runMutation(internal.automation.recordReminderAck, {
        loanId: parsed.loanId as Id<"borrowRequests">,
        idempotencyKey: parsed.idempotencyKey,
        summary: parsed.summary,
        status: parsed.status,
      });
      return jsonResponse({ ok: true, ...result }, 200);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to record ack";
      return jsonResponse({ error: message }, 400);
    }
  }),
});

http.route({
  path: "/api/n8n/workflow-error",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const verification = await verifySignedRequest({
      secret: process.env.LENDLOOP_WEBHOOK_SECRET,
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      rawPayload: rawBody,
    });

    if (!verification.ok) {
      return jsonResponse({ error: verification.reason }, 401);
    }

    let parsed: z.infer<typeof workflowErrorSchema>;
    try {
      parsed = workflowErrorSchema.parse(JSON.parse(rawBody));
    } catch {
      return jsonResponse({ error: "Invalid workflow error payload" }, 400);
    }

    const summary = `[${parsed.workflowName}${parsed.nodeName ? ` / ${parsed.nodeName}` : ""}] #${parsed.executionId}: ${parsed.errorMessage}`;

    const result = await ctx.runMutation(internal.automation.recordAutomationEvent, {
      idempotencyKey: parsed.idempotencyKey,
      loanId: parsed.loanId
        ? (parsed.loanId as Id<"borrowRequests">)
        : undefined,
      eventType: "workflow_error",
      summary,
      status: "failed",
    });

    return jsonResponse({ ok: true, ...result }, 200);
  }),
});

export default http;
