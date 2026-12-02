import type {
  DecideResponse,
  FetchPolicy,
  McpBlock,
  McpDecideResponse,
  McpDecideResult,
  McpVerdict,
  RecommendedAction,
} from "./types";
import { buildFetchPolicy, buildExplanation, isUgcPlatform, UGC_REASON_CODE } from "./utils";
import { coerceVerdict, verdictFromAction } from "./verdict";

export type StableDecisionOutput = {
  action:       RecommendedAction;
  scores:       { trust: number; threat: number; deviation: number } | null;
  reason_codes: string[];
  fetch_policy: FetchPolicy;
  explanation:  string;
  error?:       true;
  request_id?:  string;
};

export function formatDecision(result: DecideResponse): StableDecisionOutput {
  const target       = result.target.normalized;
  const reason_codes = isUgcPlatform(target)
    ? [...result.decision.reason_codes, UGC_REASON_CODE]
    : result.decision.reason_codes;

  return {
    action: result.decision.recommended_action,
    scores: {
      trust:     result.scores.trust.score,
      threat:    result.scores.threat.score,
      deviation: result.scores.deviation.score,
    },
    reason_codes,
    fetch_policy: buildFetchPolicy(result.decision.recommended_action, target, result.scores.threat.score),
    explanation:  buildExplanation(result),
    request_id:   result.request_id,
  };
}

export function formatError(action: RecommendedAction, message: string): StableDecisionOutput {
  return {
    action,
    scores:       null,
    reason_codes: ["entropy0_unavailable"],
    fetch_policy: buildFetchPolicy(action),
    explanation:  `Entropy0 could not complete the check (${message}). Defaulting to "${action}" per ENTROPY0_FAIL_MODE.`,
    error:        true,
  };
}

export function toContent(output: StableDecisionOutput) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
  };
}

export type McpDecisionOutput = {
  recommended_action: RecommendedAction;
  verdict: McpVerdict;
  reason: string;
  reason_codes: string[];
  mcp: McpBlock | null;
  request_id?: string;
  error?: true;
};

function reasonCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function formatMcpDecision(response: McpDecideResponse): McpDecisionOutput {
  const action = response.decision.recommended_action;
  const output: McpDecisionOutput = {
    recommended_action: action,
    verdict: coerceVerdict(response.decision.verdict, action),
    reason: typeof response.decision.reason === "string" ? response.decision.reason : "",
    reason_codes: reasonCodes(response.decision.reason_codes),
    mcp: response.mcp ?? null,
  };
  if (typeof response.request_id === "string" && response.request_id) {
    output.request_id = response.request_id;
  }
  return output;
}

export function formatMcpError(action: RecommendedAction, message: string): McpDecisionOutput {
  return {
    recommended_action: action,
    verdict: verdictFromAction(action),
    reason: `Entropy0 could not complete the MCP check (${message}). Defaulting to "${action}" per ENTROPY0_FAIL_MODE.`,
    reason_codes: ["entropy0_unavailable"],
    mcp: null,
    error: true,
  };
}

export function toMcpDecisionOutput(result: McpDecideResult): McpDecisionOutput {
  return result.ok
    ? formatMcpDecision(result.response)
    : formatMcpError(result.action, result.errorMessage);
}

export function toMcpContent(output: McpDecisionOutput) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
  };
}
