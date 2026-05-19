import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Entropy0Client } from "../client";
import { buildExplanation, isUrl } from "../utils";
import { formatError, toContent } from "../format";

export function registerExplainTool(server: McpServer, client: Entropy0Client): void {
  server.tool(
    "entropy0_explain_decision",
    "Returns a plain-language explanation of the decision, including key evidence and reason codes. " +
    "Use this when you only need the explanation text — for example to surface trust context to a user. " +
    "For the complete decision (scores + policy + explanation), use entropy0_check_source instead.",
    {
      target: z.string().describe("A URL or domain name to explain"),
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

      return {
        content: [{ type: "text" as const, text: buildExplanation(result.response) }],
      };
    },
  );
}
