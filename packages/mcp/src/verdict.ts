import type { McpVerdict, RecommendedAction } from "./types";

/**
 * Same mapping the MCP decide API uses.
 * proceed_with_caution and sandbox become proceed.
 * escalate_to_human becomes ask_human.
 * deny stays deny.
 */
const ACTIONS = new Set<RecommendedAction>([
  "proceed",
  "proceed_with_caution",
  "sandbox",
  "escalate_to_human",
  "deny",
]);

export function isRecommendedAction(value: unknown): value is RecommendedAction {
  return typeof value === "string" && ACTIONS.has(value as RecommendedAction);
}

export function verdictFromAction(action: RecommendedAction): McpVerdict {
  switch (action) {
    case "deny":
      return "deny";
    case "escalate_to_human":
      return "ask_human";
    case "proceed":
    case "proceed_with_caution":
    case "sandbox":
      return "proceed";
  }
}

export type FailOn = "deny" | "ask_human";

/** A row that never received a verdict because the config could not be checked. */
export type RowVerdict = McpVerdict | "error";

/**
 * Map check results to a process exit code.
 *
 * 0 — nothing crossed the fail-on threshold
 * 1 — any verdict is deny, or ask_human when failOn is ask_human
 * 2 — a server could not be checked and no verdict failed the run
 */
export function exitCodeForVerdicts(verdicts: readonly RowVerdict[], failOn: FailOn = "deny"): number {
  let sawError = false;
  for (const verdict of verdicts) {
    if (verdict === "deny") return 1;
    if (verdict === "ask_human" && failOn === "ask_human") return 1;
    if (verdict === "error") sawError = true;
  }
  return sawError ? 2 : 0;
}

export function parseFailOn(value: string): FailOn | undefined {
  if (value === "deny" || value === "ask_human") return value;
  return undefined;
}

const VERDICTS = new Set<McpVerdict>(["proceed", "deny", "ask_human"]);

export function coerceVerdict(verdict: unknown, action: RecommendedAction): McpVerdict {
  if (typeof verdict === "string" && VERDICTS.has(verdict as McpVerdict)) {
    return verdict as McpVerdict;
  }
  return verdictFromAction(action);
}
