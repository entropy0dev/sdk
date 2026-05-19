import type { DecideResponse, FetchPolicy, RecommendedAction } from "./types";

// Platforms that host user-generated content — high platform trust does not
// imply trust in individual repos, files, pages, or artifacts hosted on them.
const UGC_PLATFORMS = new Set([
  "github.com", "raw.githubusercontent.com", "gist.github.com",
  "gitlab.com", "bitbucket.org",
  "drive.google.com", "docs.google.com", "sheets.google.com",
  "dropbox.com", "dl.dropboxusercontent.com",
  "notion.so", "notion.site",
  "npmjs.com", "pypi.org",
  "vercel.app", "netlify.app", "pages.dev",
  "s3.amazonaws.com",
]);

export const UGC_REASON_CODE = "TRUSTED_PLATFORM_USER_GENERATED_CONTENT";

function extractApexDomain(target: string): string {
  const stripped = target.replace(/^https?:\/\//, "").split("/")[0].split("?")[0].toLowerCase();
  // Match known multi-part suffixes like s3.amazonaws.com, vercel.app, etc.
  return stripped;
}

export function isUgcPlatform(target: string): boolean {
  const domain = extractApexDomain(target);
  if (UGC_PLATFORMS.has(domain)) return true;
  // Catch subdomains: *.s3.amazonaws.com, *.vercel.app, etc.
  for (const p of UGC_PLATFORMS) {
    if (domain.endsWith("." + p)) return true;
  }
  return false;
}

export function buildFetchPolicy(action: RecommendedAction, target?: string, threatScore?: number): FetchPolicy {
  switch (action) {
    case "proceed": {
      if (target && isUgcPlatform(target)) {
        return {
          allow_fetch:       true,
          allow_credentials: false,
          allow_javascript:  true,
          allow_downloads:   "path_dependent",
          content_treatment: "platform_trusted_content_unverified",
        };
      }
      // Non-trivial threat (≥30) even on a proceed decision: drop credentials,
      // soften content treatment. All three engines should shape agent behavior.
      if (threatScore !== undefined && threatScore >= 30) {
        return {
          allow_fetch:       true,
          allow_credentials: false,
          allow_javascript:  true,
          allow_downloads:   true,
          content_treatment: "cautious",
        };
      }
      return {
        allow_fetch: true, allow_credentials: true,
        allow_javascript: true, allow_downloads: true,
        content_treatment: "trusted",
      };
    }
    case "proceed_with_caution":
      return {
        allow_fetch: true, allow_credentials: false,
        allow_javascript: true, allow_downloads: false,
        content_treatment: "cautious",
      };
    case "sandbox":
      return {
        allow_fetch: true, allow_credentials: false,
        allow_javascript: false, allow_downloads: false,
        content_treatment: "untrusted",
      };
    case "escalate_to_human":
    case "deny":
      return {
        allow_fetch: false, allow_credentials: false,
        allow_javascript: false, allow_downloads: false,
        content_treatment: "blocked",
      };
  }
}

export function buildExplanation(result: DecideResponse): string {
  const { scores, decision, uncertainty, temporal_state } = result;
  const domain = result.target.normalized;
  const action = decision.recommended_action.replace(/_/g, " ");
  const conf   = Math.round(decision.action_confidence * 100);

  const lines: string[] = [
    `${domain} — recommended action: ${action} (${conf}% confidence)`,
    "",
    `Trust: ${scores.trust.score}/100 · Threat: ${scores.threat.score}/100 · Deviation: ${scores.deviation.score}/100`,
  ];

  if (isUgcPlatform(domain)) {
    lines.push(
      "",
      "Note: this domain has a strong platform trust posture, but it hosts user-generated content. " +
      "Individual repos, raw files, release assets, and downloads may carry separate artifact-level risk " +
      "and should be evaluated at the URL level before being treated as trusted.",
    );
  }

  if (decision.decision_rationale.primary_reason_codes.length > 0) {
    const codes = decision.decision_rationale.primary_reason_codes
      .map((c) => c.toLowerCase().replace(/_/g, " "))
      .join(", ");
    lines.push(`Primary signals: ${codes}`);
  }

  if (uncertainty.requires_human_review) {
    lines.push(`Human review recommended — ${uncertainty.drivers.join("; ")}`);
  }

  if (temporal_state) {
    if (temporal_state.is_first_observation) {
      lines.push("", "First observation — no prior state history for this domain.");
    } else if (!temporal_state.days_since_last) {
      // Same-day rescan or days_since_last null/0 — suppress tautological transition line
      lines.push("", `Domain state consistent with previous scan (${temporal_state.observation_count} total observations).`);
    } else {
      const days = temporal_state.days_since_last === 1 ? "1 day" : `${temporal_state.days_since_last} days`;
      const prob = temporal_state.transition_prob !== null
        ? ` This transition occurs in ${Math.round(temporal_state.transition_prob * 100)}% of similar domains.`
        : "";
      lines.push("", `Last observed ${days} ago (${temporal_state.observation_count} total scans).${prob}`);
      if (temporal_state.changed_quickly) {
        lines.push("Rapid state change detected — treat elevated scores with extra caution.");
      }
    }
  }

  if (result.evidence?.highlights && result.evidence.highlights.length > 0) {
    lines.push("", "Evidence highlights:");
    for (const h of result.evidence.highlights.slice(0, 5)) {
      const sign = h.impact === "positive" ? "+" : h.impact === "negative" ? "-" : "~";
      lines.push(`  ${sign} ${h.label}`);
    }
  }

  return lines.join("\n");
}

export function isUrl(value: string): boolean {
  return value.startsWith("http://") || value.startsWith("https://");
}
