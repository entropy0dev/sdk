// ── Entity Provenance & Identity Confidence types ─────────────────────────
//
// Phase 0 data contract. Every signal the backend emits about entity identity
// should map to one of these shapes. The backend owns production; the SDK owns
// the output contract.

/** What kind of evidence this piece represents. */
export type ProvenanceEvidenceType =
  | "canonical_link"          // domain linked from a canonical page of the entity
  | "verified_social_link"    // domain linked from a verified social account
  | "dns_nameserver"          // nameserver pattern matches entity infrastructure
  | "asn_match"               // ASN is known to be operated by the entity
  | "certificate_org"         // certificate Subject Org matches entity
  | "certificate_history"     // cert issuance history consistent with entity over time
  | "redirect_chain"          // redirect path passes through entity-controlled domain
  | "rdap_registrant"         // RDAP/WHOIS registrant org matches entity
  | "historical_consistency"  // domain consistently observed as entity-associated over time
  | "known_product_reference"; // entity has publicly named this domain as their own

/** Whether the evidence supports or contradicts the identity claim. */
export type ProvenancePolarity = "supports" | "weakens" | "conflicts" | "neutral";

/** How strong this individual piece of evidence is on its own. */
export type EvidenceStrength = "weak" | "medium" | "strong";

/** How reliable the source of this evidence is. */
export type SourceReliability = "low" | "medium" | "high";

/** A single observed piece of provenance evidence. */
export interface ProvenanceEvidence {
  evidence_type:      ProvenanceEvidenceType;
  polarity:           ProvenancePolarity;
  strength:           EvidenceStrength;
  /** Human-readable detail explaining what was observed. */
  detail:             string;
  /** ISO 8601 timestamp of when this evidence was observed. */
  observed_at:        string;
  source_reliability: SourceReliability;
}

/**
 * The rolled-up identity posture for this domain.
 *
 * Ordered from strongest positive confidence to strongest negative.
 */
export type IdentityPosture =
  | "canonical_entity_domain"              // e.g. google.com — unambiguously the entity
  | "strongly_supported_entity_domain"     // e.g. ai.studio — multiple strong signals support Google
  | "likely_authorized_or_delegated"       // campaign/product/partner domain with partial signals
  | "claim_detected_provenance_incomplete" // page asserts entity but infrastructure evidence is thin
  | "claim_conflicts_with_infrastructure"  // page claims entity but DNS/cert/ASN say otherwise
  | "possible_impersonation"               // strong conflict — claim and infrastructure directly contradict
  | "no_identity_claim_detected";          // no entity association found

/**
 * The complete identity assessment for a domain.
 *
 * Present when the engine detects or evaluates an entity relationship.
 * Absent when no entity context is relevant (generic, unbranded domains).
 *
 * This is NOT a verdict. It is a structured summary of evidence.
 * Consumers should read `posture` + `confidence` + `analyst_note` together.
 */
export interface IdentityAssessment {
  /** The entity this domain appears to represent, if any (e.g. "Google", "Stripe"). */
  claimed_entity:       string | null;
  posture:              IdentityPosture;
  confidence:           "low" | "medium" | "high";
  supporting_evidence:  ProvenanceEvidence[];
  conflicting_evidence: ProvenanceEvidence[];
  /** Checks not performed or data not available for this evaluation. */
  missing_evidence:     string[];
  /** Plain-language summary of the identity assessment. Safe to surface to end users. */
  analyst_note:         string;
}
