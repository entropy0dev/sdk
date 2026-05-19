from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

Action = str  # "proceed" | "proceed_with_caution" | "sandbox" | "escalate_to_human" | "deny"

SAFE_ACTIONS: frozenset[str] = frozenset({"proceed", "proceed_with_caution"})


@dataclass(frozen=True)
class Scores:
    trust: int
    threat: int
    deviation: int


@dataclass(frozen=True)
class TemporalState:
    is_first_observation: bool
    observation_count: int
    days_since_last: int | None
    transition_prob: float | None
    risk_multiplier: float
    changed_quickly: bool
    cohort_match_percentile: int | None
    plain_english_summary: str
    explanation: str

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> TemporalState:
        return cls(
            is_first_observation=d.get("is_first_observation", True),
            observation_count=d.get("observation_count", 1),
            days_since_last=d.get("days_since_last"),
            transition_prob=d.get("transition_prob"),
            risk_multiplier=d.get("risk_multiplier", 1.0),
            changed_quickly=d.get("changed_quickly", False),
            cohort_match_percentile=d.get("cohort_match_percentile"),
            plain_english_summary=d.get("plain_english_summary", ""),
            explanation=d.get("explanation", ""),
        )


@dataclass(frozen=True)
class DecisionResult:
    """Parsed response from POST /v1/decide."""

    action: Action
    action_confidence: float
    scores: Scores
    reason_codes: list[str]
    target_value: str
    temporal_state: TemporalState | None
    raw: dict[str, Any] = field(repr=False)

    @property
    def should_fetch(self) -> bool:
        """True when the recommended action allows automated fetch.

        Specifically: action is 'proceed' or 'proceed_with_caution'.
        This reflects source-level infrastructure signals under the selected
        policy — it is not a guarantee that the page content is safe.
        """
        return self.action in SAFE_ACTIONS

    @property
    def is_allowed(self) -> bool:
        """Alias for should_fetch."""
        return self.should_fetch

    @property
    def is_safe(self) -> bool:
        """Alias for should_fetch.

        Note: 'safe' here means the action allows automated fetch under the
        selected policy, not that the source or page content is safe.
        Use should_fetch or is_allowed for clearer intent.
        """
        return self.should_fetch

    @classmethod
    def _from_response(cls, data: dict[str, Any], target_value: str) -> DecisionResult:
        decision = data.get("decision", {})
        scores_raw = data.get("scores", {})

        def score(key: str) -> int:
            v = scores_raw.get(key, {})
            return v.get("score", 0) if isinstance(v, dict) else int(v)

        ts_raw = data.get("temporal_state")
        temporal = TemporalState._from_dict(ts_raw) if ts_raw else None

        return cls(
            action=decision.get("recommended_action", "sandbox"),
            action_confidence=decision.get("action_confidence", 0.0),
            scores=Scores(
                trust=score("trust"),
                threat=score("threat"),
                deviation=score("deviation"),
            ),
            reason_codes=decision.get("reason_codes", []),
            target_value=target_value,
            temporal_state=temporal,
            raw=data,
        )
