import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createClient } from "../src/client";
import { toMcpDecisionOutput } from "../src/format";

const originalFetch = globalThis.fetch;
const originalFailMode = process.env.ENTROPY0_FAIL_MODE;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalFailMode === undefined) delete process.env.ENTROPY0_FAIL_MODE;
  else process.env.ENTROPY0_FAIL_MODE = originalFailMode;
});

const sample = {
  request_id: "dec_9f3c",
  version: "2026-11-28",
  target: { type: "mcp_server", name: "io.github.example/weather", normalized: "https://mcp.example.com/mcp" },
  decision: {
    recommended_action: "escalate_to_human",
    verdict: "ask_human",
    action_confidence: 0.8,
    reason: "Tool descriptions changed 6 hours after the previous snapshot.",
    reason_codes: ["MCP_TOOL_DESCRIPTION_DRIFT"],
    publisher_action: "proceed",
  },
  mcp: {
    publisher_domain: "mcp.example.com",
    package: { registry: "npm", name: "@example/weather-mcp", created_at: null, maintainers: null },
    capabilities: [],
    tools_hash: "sha256:abc",
    drift: { changed: true, previous_hash: "sha256:def", last_seen_at: "2026-11-28T12:04:00.000Z" },
    registry_status: "active",
  },
};

describe("decideMcp", () => {
  it("POSTs /v1/mcp/decide and returns the decision plus the mcp block", async () => {
    let seenUrl = "";
    let seenBody = "";
    const seenHeaders: Record<string, string> = {};
    globalThis.fetch = async (input, init) => {
      seenUrl = String(input);
      seenBody = String(init?.body ?? "");
      const headers = init?.headers as Record<string, string>;
      Object.assign(seenHeaders, headers);
      return new Response(JSON.stringify(sample), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const result = await createClient("sk_ent0_test").decideMcp({
      url: "https://mcp.example.com/mcp",
      name: "io.github.example/weather",
      package: "npm:@example/weather-mcp",
      repository: "https://github.com/example/weather-mcp",
      policyProfile: "strict",
      tools: [{
        name: "get_forecast",
        description: "Return the weather forecast for a city.",
        inputSchema: { type: "object", properties: { city: { type: "string" } } },
        annotations: { readOnlyHint: true },
      }],
    });

    assert.equal(seenUrl, "https://entropy0.ai/api/v1/mcp/decide");
    assert.equal(seenHeaders["X-API-Key"], "sk_ent0_test");
    assert.equal(seenHeaders["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(seenBody), {
      url: "https://mcp.example.com/mcp",
      name: "io.github.example/weather",
      package: "npm:@example/weather-mcp",
      repository: "https://github.com/example/weather-mcp",
      policy: { profile: "strict" },
      tools: [{
        name: "get_forecast",
        description: "Return the weather forecast for a city.",
        inputSchema: { type: "object", properties: { city: { type: "string" } } },
        annotations: { readOnlyHint: true },
      }],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const output = toMcpDecisionOutput(result);
    assert.equal(output.verdict, "ask_human");
    assert.equal(output.recommended_action, "escalate_to_human");
    assert.equal(output.reason, sample.decision.reason);
    assert.deepEqual(output.reason_codes, ["MCP_TOOL_DESCRIPTION_DRIFT"]);
    assert.equal(output.mcp?.publisher_domain, "mcp.example.com");
    assert.equal(output.mcp?.drift?.changed, true);
  });

  it("honours ENTROPY0_FAIL_MODE for HTTP and network failures", async () => {
    process.env.ENTROPY0_FAIL_MODE = "sandbox";
    globalThis.fetch = async () => new Response(JSON.stringify({
      error: { message: "engine down, key sk_ent0_supersecret" },
    }), { status: 503 });

    const httpFailure = await createClient("sk_ent0_test").decideMcp({ url: "https://mcp.example.com/mcp" });
    assert.equal(httpFailure.ok, false);
    if (!httpFailure.ok) {
      assert.equal(httpFailure.action, "sandbox");
      assert.equal(httpFailure.verdict, "proceed");
      assert.match(httpFailure.errorMessage, /API error 503/);
      assert.equal(httpFailure.errorMessage.includes("sk_ent0_supersecret"), false);
    }

    delete process.env.ENTROPY0_FAIL_MODE;
    globalThis.fetch = async () => {
      throw new Error("connect failed sk_ent0_supersecret https://entropy0.ai/api/v1/mcp/decide");
    };
    const defaultFailure = await createClient("sk_ent0_test").decideMcp({ package: "npm:pkg" });
    assert.equal(defaultFailure.ok, false);
    if (!defaultFailure.ok) {
      assert.equal(defaultFailure.action, "sandbox");
      assert.equal(defaultFailure.verdict, "proceed");
      assert.equal(defaultFailure.errorMessage.includes("sk_ent0_supersecret"), false);
      assert.equal(defaultFailure.errorMessage.includes("entropy0.ai"), false);
    }

    process.env.ENTROPY0_FAIL_MODE = "deny";
    globalThis.fetch = async () => {
      throw new Error("network down");
    };
    const denyFailure = await createClient("sk_ent0_test").decideMcp({ name: "io.github.example/weather" });
    assert.equal(denyFailure.ok, false);
    if (!denyFailure.ok) {
      assert.equal(denyFailure.action, "deny");
      assert.equal(denyFailure.verdict, "deny");
      const output = toMcpDecisionOutput(denyFailure);
      assert.equal(output.error, true);
      assert.equal(output.verdict, "deny");
      assert.deepEqual(output.reason_codes, ["entropy0_unavailable"]);
    }
  });
});
