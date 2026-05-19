import type { DecideResponse, FetchPolicy, RecommendedAction } from "./types";
import { buildFetchPolicy, buildExplanation, isUgcPlatform, UGC_REASON_CODE } from "./utils";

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
