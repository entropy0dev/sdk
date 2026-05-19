export type Action =
  | "proceed"
  | "proceed_with_caution"
  | "sandbox"
  | "escalate_to_human"
  | "deny";

export const SAFE_ACTIONS: readonly Action[] = ["proceed", "proceed_with_caution"];

export interface Scores {
  trust: number;
  threat: number;
  deviation: number;
}

export interface TemporalState {
  first_seen: string | null;
  last_seen: string | null;
  observation_days: number | null;
  scan_count: number | null;
}

// Raw shape returned by the /v1/decide API
export interface RawDecisionResponse {
  request_id: string;
  version: string;
  target: { type: "domain" | "url"; value: string; normalized: string };
  scores: {
    trust:     { score: number; confidence: number };
    threat:    { score: number; confidence: number };
    deviation: { score: number; confidence: number };
  };
  decision: {
    recommended_action: Action;
    action_confidence: number;
    reason_codes: string[];
  };
  temporal_state?: TemporalState | null;
  validity: { evaluated_at: string; valid_until: string; ttl_seconds: number };
}

export interface DecideOptions {
  /** Policy profile to apply. Defaults to "balanced". */
  policyProfile?: "open" | "balanced" | "strict" | "critical";
  /** Target type. Defaults to "domain". Use "url" on Team+ plans. */
  targetType?: "domain" | "url";
}

export interface ClientOptions {
  /** Entropy0 API key. Falls back to ENTROPY0_API_KEY env var. */
  apiKey?: string;
  /** Override base URL. Defaults to https://entropy0.ai/api */
  baseUrl?: string;
  /** Default policy profile. Defaults to "balanced". */
  defaultPolicy?: "open" | "balanced" | "strict" | "critical";
  /** Request timeout in ms. Defaults to 10000. */
  timeoutMs?: number;
}
