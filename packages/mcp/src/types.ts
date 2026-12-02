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

export type McpVerdict = "proceed" | "deny" | "ask_human";

/** One tool from a client-supplied MCP tools/list snapshot. */
export type McpToolSnapshot = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
};

export type McpDecideParams = {
  url?: string;
  /** Official MCP registry name, for example io.github.example/weather. */
  name?: string;
  /** Registry-qualified package, for example npm:@example/server or pypi:mcp-server-git. */
  package?: string;
  repository?: string;
  tools?: McpToolSnapshot[];
  policyProfile?: PolicyProfile;
};

export type McpPackageInfo = {
  registry?: string;
  name?: string;
  created_at?: string | null;
  maintainers?: unknown;
};

export type McpBlock = {
  publisher_domain?: string | null;
  package?: McpPackageInfo | null;
  capabilities?: unknown[];
  tools_hash?: string | null;
  drift?: {
    changed?: boolean;
    previous_hash?: string | null;
    last_seen_at?: string | null;
  } | null;
  registry_status?: string | null;
};

export type McpDecideResponse = {
  request_id?: string;
  version?: string;
  target?: {
    type?: string;
    name?: string | null;
    normalized?: string | null;
    value?: string;
  };
  decision: {
    recommended_action: RecommendedAction;
    verdict?: McpVerdict | string;
    action_confidence?: number;
    reason?: string;
    reason_codes?: string[];
    publisher_action?: RecommendedAction;
  };
  scores?: DecideResponse["scores"];
  mcp?: McpBlock | null;
  validity?: {
    evaluated_at?: string;
    valid_until?: string;
    ttl_seconds?: number;
  };
};

export type McpDecideResult =
  | { ok: true; response: McpDecideResponse }
  | { ok: false; action: RecommendedAction; verdict: McpVerdict; errorMessage: string };

export type FetchPolicy = {
  allow_fetch:       boolean;
  allow_credentials: boolean;
  allow_javascript:  boolean;
  allow_downloads:   boolean | "path_dependent";
  content_treatment: "trusted" | "cautious" | "untrusted" | "blocked" | "platform_trusted_content_unverified";
};

export type ProvenanceEvidenceType =
  | "canonical_link"
  | "verified_social_link"
  | "dns_nameserver"
  | "asn_match"
  | "certificate_org"
  | "certificate_history"
  | "redirect_chain"
  | "rdap_registrant"
  | "historical_consistency"
  | "known_product_reference";

export type ProvenanceEvidence = {
  evidence_type:      ProvenanceEvidenceType;
  polarity:           "supports" | "weakens" | "conflicts" | "neutral";
  strength:           "weak" | "medium" | "strong";
  detail:             string;
  observed_at:        string;
  source_reliability: "low" | "medium" | "high";
};

export type IdentityPosture =
  | "canonical_entity_domain"
  | "strongly_supported_entity_domain"
  | "likely_authorized_or_delegated"
  | "claim_detected_provenance_incomplete"
  | "claim_conflicts_with_infrastructure"
  | "possible_impersonation"
  | "no_identity_claim_detected";

export type IdentityAssessment = {
  claimed_entity:       string | null;
  posture:              IdentityPosture;
  confidence:           "low" | "medium" | "high";
  supporting_evidence:  ProvenanceEvidence[];
  conflicting_evidence: ProvenanceEvidence[];
  missing_evidence:     string[];
  analyst_note:         string;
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
  identity_assessment?: IdentityAssessment;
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
