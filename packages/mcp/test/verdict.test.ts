import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatMcpDecision, formatMcpError } from "../src/format";
import { missingMcpTargetMessage } from "../src/tools/decide-mcp";
import type { McpDecideResponse } from "../src/types";
import { exitCodeForVerdicts, verdictFromAction } from "../src/verdict";

describe("verdictFromAction", () => {
  it("maps sandbox and proceed_with_caution to proceed, and escalate_to_human to ask_human", () => {
    assert.equal(verdictFromAction("proceed"), "proceed");
    assert.equal(verdictFromAction("proceed_with_caution"), "proceed");
    assert.equal(verdictFromAction("sandbox"), "proceed");
    assert.equal(verdictFromAction("escalate_to_human"), "ask_human");
    assert.equal(verdictFromAction("deny"), "deny");
  });
});

describe("exitCodeForVerdicts", () => {
  it("returns 0 when every verdict is allowed", () => {
    assert.equal(exitCodeForVerdicts([]), 0);
    assert.equal(exitCodeForVerdicts(["proceed", "proceed"]), 0);
    assert.equal(exitCodeForVerdicts(["proceed", "ask_human"]), 0);
    assert.equal(exitCodeForVerdicts(["ask_human"], "deny"), 0);
  });

  it("returns 1 when any verdict is deny", () => {
    assert.equal(exitCodeForVerdicts(["proceed", "deny"]), 1);
    assert.equal(exitCodeForVerdicts(["deny"], "ask_human"), 1);
    assert.equal(exitCodeForVerdicts(["ask_human", "deny", "error"]), 1);
  });

  it("returns 1 for ask_human only when fail-on is ask_human", () => {
    assert.equal(exitCodeForVerdicts(["proceed", "ask_human"], "ask_human"), 1);
    assert.equal(exitCodeForVerdicts(["ask_human", "ask_human"], "ask_human"), 1);
    assert.equal(exitCodeForVerdicts(["proceed"], "ask_human"), 0);
  });

  it("returns 2 for a local error when no verdict fails the run", () => {
    assert.equal(exitCodeForVerdicts(["proceed", "error"]), 2);
    assert.equal(exitCodeForVerdicts(["error"]), 2);
    assert.equal(exitCodeForVerdicts(["ask_human", "error"], "deny"), 2);
    assert.equal(exitCodeForVerdicts(["ask_human", "error"], "ask_human"), 1);
  });
});

describe("MCP decision formatting", () => {
  it("keeps the API verdict and the mcp block", () => {
    const response: McpDecideResponse = {
      request_id: "dec_123",
      decision: {
        recommended_action: "escalate_to_human",
        verdict: "ask_human",
        reason: "Tool descriptions changed.",
        reason_codes: ["MCP_TOOL_DESCRIPTION_DRIFT"],
      },
      mcp: {
        publisher_domain: "mcp.example.com",
        tools_hash: "sha256:abc",
        registry_status: "active",
      },
    };
    assert.deepEqual(formatMcpDecision(response), {
      recommended_action: "escalate_to_human",
      verdict: "ask_human",
      reason: "Tool descriptions changed.",
      reason_codes: ["MCP_TOOL_DESCRIPTION_DRIFT"],
      mcp: response.mcp,
      request_id: "dec_123",
    });
  });

  it("derives a verdict when the API omits or sends an unknown one", () => {
    const omitted: McpDecideResponse = {
      decision: { recommended_action: "sandbox", reason_codes: [] },
    };
    assert.equal(formatMcpDecision(omitted).verdict, "proceed");

    const unknown: McpDecideResponse = {
      decision: { recommended_action: "deny", verdict: "block", reason_codes: ["X"] },
    };
    assert.equal(formatMcpDecision(unknown).verdict, "deny");
  });

  it("maps fail-mode actions onto the same verdict vocabulary", () => {
    const sandbox = formatMcpError("sandbox", "request timed out");
    assert.equal(sandbox.recommended_action, "sandbox");
    assert.equal(sandbox.verdict, "proceed");
    assert.deepEqual(sandbox.reason_codes, ["entropy0_unavailable"]);
    assert.equal(sandbox.mcp, null);
    assert.equal(sandbox.error, true);
    assert.match(sandbox.reason, /ENTROPY0_FAIL_MODE/);

    const deny = formatMcpError("deny", "API error 503: down");
    assert.equal(deny.verdict, "deny");
    assert.equal(deny.recommended_action, "deny");
  });
});

describe("missingMcpTargetMessage", () => {
  it("requires at least one identifier and treats blank strings as missing", () => {
    assert.match(missingMcpTargetMessage({}) ?? "", /at least one/);
    assert.match(missingMcpTargetMessage({ url: "  ", name: "" }) ?? "", /at least one/);
    assert.equal(missingMcpTargetMessage({ package: "npm:pkg" }), undefined);
    assert.equal(missingMcpTargetMessage({ repository: "https://github.com/acme/server" }), undefined);
    assert.equal(missingMcpTargetMessage({ name: "io.github.example/weather" }), undefined);
    assert.equal(missingMcpTargetMessage({ url: "https://mcp.example.com/mcp" }), undefined);
  });
});
