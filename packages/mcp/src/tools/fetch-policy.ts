import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Entropy0Client } from "../client";
import { buildFetchPolicy } from "../utils";
import { formatError, toContent } from "../format";
import { isUrl } from "../utils";

export function registerFetchPolicyTool(server: McpServer, client: Entropy0Client): void {
  server.tool(
    "entropy0_get_fetch_policy",
    "Returns only the fetch policy for a URL or domain — allow/block flags for credentials, " +
    "JavaScript, and downloads, plus a content_treatment label. " +
    "Use this when you only need the policy flags and not the full score breakdown. " +
    "For the complete decision (scores + reason codes + policy + explanation), use entropy0_decide_url or entropy0_decide_domain instead.",
    {
      target: z.string().describe("A full URL (https://...) or a bare domain name"),
    },
    async ({ target }) => {
      const result = await client.decide({
        targetType:             isUrl(target) ? "url" : "domain",
        targetValue:            target,
        interactionKind:        "fetch",
        interactionMode:        "read_only",
        interactionSensitivity: "medium",
        policyProfile:          "balanced",
      });

      if (!result.ok) {
        return toContent(formatError(result.action, result.errorMessage));
      }

      const { response } = result;
      const policy = buildFetchPolicy(response.decision.recommended_action, response.target.normalized, response.scores.threat.score);

      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({
            action:       response.decision.recommended_action,
            ...policy,
            reason_codes: response.decision.decision_rationale.primary_reason_codes,
            evaluated_at: response.validity.evaluated_at,
            valid_until:  response.validity.valid_until,
          }, null, 2),
        }],
      };
    },
  );
}
