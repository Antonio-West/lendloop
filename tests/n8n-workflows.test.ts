import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

interface N8nNode {
  id: string;
  name: string;
  type: string;
  parameters?: {
    options?: {
      retry?: {
        retryOnFail?: boolean;
        maxTries?: number;
      };
    };
  };
}

interface N8nWorkflow {
  name: string;
  nodes: N8nNode[];
  connections: Record<string, unknown>;
  settings?: {
    errorWorkflow?: string;
  };
}

const WORKFLOW_DIR = path.resolve(process.cwd(), "n8n", "workflows");

function readWorkflow(fileName: string): { raw: string; parsed: N8nWorkflow } {
  const fullPath = path.join(WORKFLOW_DIR, fileName);
  const raw = fs.readFileSync(fullPath, "utf8");
  return { raw, parsed: JSON.parse(raw) as N8nWorkflow };
}

describe("Exported n8n workflows", () => {
  const files = [
    "01-request-notification.json",
    "02-overdue-reminders.json",
    "03-error-handler.json",
  ];

  it("exist, parse cleanly, and contain zero hardcoded secrets", () => {
    for (const file of files) {
      const { raw, parsed } = readWorkflow(file);
      expect(parsed.name).toBeTruthy();
      expect(Array.isArray(parsed.nodes)).toBe(true);
      expect(parsed.nodes.length).toBeGreaterThanOrEqual(3);
      expect(parsed.connections).toBeTypeOf("object");

      expect(raw).not.toMatch(/\bsk_(test|live)_/);
      expect(raw).not.toMatch(/\bpk_(test|live)_/);
      expect(raw).toContain("$env.LENDLOOP_WEBHOOK_SECRET");
    }
  });

  it("wire primary workflows to the dedicated Error Handler workflow", () => {
    const wf1 = readWorkflow("01-request-notification.json").parsed;
    const wf2 = readWorkflow("02-overdue-reminders.json").parsed;

    expect(wf1.settings?.errorWorkflow).toBe("LendLoop - Error Handler");
    expect(wf2.settings?.errorWorkflow).toBe("LendLoop - Error Handler");
  });

  it("enable retryOnFail on all HTTP Request nodes and include an Error Trigger workflow", () => {
    for (const file of files) {
      const { parsed } = readWorkflow(file);
      const httpNodes = parsed.nodes.filter(
        (n) => n.type === "n8n-nodes-base.httpRequest"
      );
      for (const node of httpNodes) {
        expect(node.parameters?.options?.retry?.retryOnFail).toBe(true);
        expect(node.parameters?.options?.retry?.maxTries).toBeGreaterThanOrEqual(2);
      }
    }

    const wf3 = readWorkflow("03-error-handler.json").parsed;
    expect(
      wf3.nodes.some((n) => n.type === "n8n-nodes-base.errorTrigger")
    ).toBe(true);
  });
});
