import type { Action, RawDecisionResponse, Scores, TemporalState } from "./types.js";
import { SAFE_ACTIONS } from "./types.js";

export class DecisionResult {
  /** Recommended action from Entropy0. */
  readonly action: Action;
  /** Trust, Threat, and Deviation scores (0–100). */
  readonly scores: Scores;
  /** Reason codes explaining the decision. */
  readonly reasonCodes: string[];
  /** The evaluated target value (domain or URL). */
  readonly targetValue: string;
  /** Whether the target was evaluated as a domain or full URL. */
  readonly targetType: "domain" | "url";
  /** Unique request ID for this decision. */
  readonly requestId: string;
  /** Temporal observations for this target. */
  readonly temporalState: TemporalState | null;
  /** The raw API response. */
  readonly raw: RawDecisionResponse;

  constructor(raw: RawDecisionResponse) {
    this.raw = raw;
    this.action = raw.decision.recommended_action;
    this.scores = {
      trust:     raw.scores.trust.score,
      threat:    raw.scores.threat.score,
      deviation: raw.scores.deviation.score,
    };
    this.reasonCodes  = raw.decision.reason_codes;
    this.targetValue  = raw.target.value;
    this.targetType   = raw.target.type;
    this.requestId    = raw.request_id;
    this.temporalState = raw.temporal_state ?? null;
  }

  /** True when the action allows automated fetch (proceed or proceed_with_caution).
   *  Reflects source-level infrastructure signals — not a guarantee of content safety. */
  get shouldFetch(): boolean {
    return (SAFE_ACTIONS as readonly string[]).includes(this.action);
  }

  /** Alias for shouldFetch. */
  get isAllowed(): boolean {
    return this.shouldFetch;
  }
}
