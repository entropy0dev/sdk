import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Entropy0Client } from "../client";
import { buildFetchPolicy, isUrl, isUgcPlatform, UGC_REASON_CODE } from "../utils";
import type { RecommendedAction } from "../types";

type FilterEntry = {
  url:          string;
  action:       RecommendedAction;
  fetch_policy: ReturnType<typeof buildFetchPolicy>;
  reason_codes: string[];
  scores?:      { trust: number; threat: number; deviation: number };
  error?:       true;
};

function bucket(action: RecommendedAction): "approved" | "sandboxed" | "denied" {
  if (action === "proceed" || action === "proceed_with_caution") return "approved";
  if (action === "deny") return "denied";
  return "sandboxed"; // sandbox + escalate_to_human
}

export function registerFilterUrlsTool(server: McpServer, client: Entropy0Client): void {
  server.tool(
    "entropy0_filter_urls",
    "Evaluate a list of URLs or domains in parallel and return them grouped by trust decision: " +
    "approved (proceed/proceed_with_caution), sandboxed, or denied. " +
    "Use this after a web search to gate which sources the agent may fetch before ingestion. " +
    "Maximum 20 URLs per call.",
    {
      urls: z.array(z.string()).min(1).max(20).describe(
        "List of full URLs (https://...) or bare domain names to evaluate — max 20"
      ),
    },
    async ({ urls }) => {
      const settled = await Promise.allSettled(
        urls.map(async (url) => {
          const result = await client.decide({
            targetType:             isUrl(url) ? "url" : "domain",
            targetValue:            url,
            interactionKind:        "fetch",
            interactionMode:        "read_only",
            interactionSensitivity: "medium",
            policyProfile:          "balanced",
          });
          return { url, result };
        }),
      );

      const approved:  FilterEntry[] = [];
      const sandboxed: FilterEntry[] = [];
      const denied:    FilterEntry[] = [];

      for (const r of settled) {
        if (r.status === "rejected") continue; // decide() never throws, but guard anyway
        const { url, result } = r.value;

        const action      = result.ok ? result.response.decision.recommended_action : result.action;
        const normalized  = result.ok ? result.response.target.normalized : url;
        const threatScore = result.ok ? result.response.scores.threat.score : undefined;

        const reason_codes = result.ok
          ? (isUgcPlatform(normalized)
              ? [...result.response.decision.reason_codes, UGC_REASON_CODE]
              : result.response.decision.reason_codes)
          : ["entropy0_unavailable"];

        const entry: FilterEntry = {
          url,
          action,
          fetch_policy: buildFetchPolicy(action, normalized, threatScore),
          reason_codes,
          ...(result.ok
            ? { scores: {
                trust:     result.response.scores.trust.score,
                threat:    result.response.scores.threat.score,
                deviation: result.response.scores.deviation.score,
              }}
            : { error: true }),
        };

        const b = bucket(action);
        if (b === "approved")  approved.push(entry);
        else if (b === "denied") denied.push(entry);
        else sandboxed.push(entry);
      }

      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({
            approved,
            sandboxed,
            denied,
            summary: `${approved.length} approved, ${sandboxed.length} sandboxed, ${denied.length} denied — ${urls.length} evaluated`,
          }, null, 2),
        }],
      };
    },
  );
}
