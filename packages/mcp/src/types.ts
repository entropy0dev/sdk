export type InteractionKind =
  | "navigate"
  | "fetch"
  | "enrich"
  | "download_file"
  | "submit_credentials"
  | "initiate_payment";

export type InteractionMode = "read_only" | "transactional" | "privileged";

export type InteractionSensitivity = "low" | "medium" | "high" | "critical";

export type PolicyProfile = "open" | "balanced" | "strict" | "critical";

export type RecommendedAction =
  | "proceed"
  | "proceed_with_caution"
  | "sandbox"
  | "escalate_to_human"
  | "deny";

export type FetchPolicy = {
  allow_fetch:       boolean;
  allow_credentials: boolean;
  allow_javascript:  boolean;
  allow_downloads:   boolean | "path_dependent";
  content_treatment: "trusted" | "cautious" | "untrusted" | "blocked" | "platform_trusted_content_unverified";
};

export type DecideResponse = {
  request_id: string;
  version: string;
  target: { type: string; value: string; normalized: string };
  scores: {
    trust:     { score: number; confidence: number };
    threat:    { score: number; confidence: number };
    deviation: { score: number; confidence: number };
  };
  decision: {
    recommended_action: RecommendedAction;
    action_confidence: number;
    reason_codes: string[];
    decision_rationale: {
      primary_reason_codes: string[];
      uncertainty_influencers: string[];
    };
  };
  uncertainty: {
    state: string;
    requires_human_review: boolean;
    drivers: string[];
  };
  validity: {
    evaluated_at: string;
    valid_until: string;
    ttl_seconds: number;
  };
  evidence?: {
    highlights: Array<{
      code: string;
      label: string;
      impact: "positive" | "negative" | "mixed";
      strength: number;
    }>;
    source_count: number;
  };
  temporal_state?: {
    is_first_observation:    boolean;
    observation_count:       number;
    days_since_last:         number | null;
    transition_prob:         number | null;
    risk_multiplier:         number;
    changed_quickly:         boolean;
    cohort_match_percentile: number | null;
    plain_english_summary:   string;
    explanation:             string;
  };
};
