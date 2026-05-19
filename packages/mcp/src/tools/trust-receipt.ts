import { z } from "zod";
import { randomBytes } from "crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Entropy0Client } from "../client";
import { buildFetchPolicy } from "../utils";
import { isUrl } from "../utils";
import { formatError, toContent } from "../format";

export function registerTrustReceiptTool(server: McpServer, client: Entropy0Client): void {
  server.tool(
    "entropy0_create_trust_receipt",
    "Create a structured trust receipt that records the entropy0 evaluation result alongside " +
    "the action the agent actually took. " +
    "Use this to attach auditable evidence to agent actions before writing to logs, memory, " +
    "or an audit trail. Every external source should get a trust receipt before it enters " +
    "the agent workflow.",
    {
      target:       z.string().describe("A URL or domain name that was evaluated"),
      action_taken: z.string().describe(
        "What the agent did after evaluation (e.g. 'fetched', 'skipped', 'sandboxed', 'escalated')"
      ),
      notes:      z.string().optional().describe("Optional context about why this action was taken"),
      session_id: z.string().optional().describe("Optional trace or session identifier for correlation"),
    },
    async ({ target, action_taken, notes, session_id }) => {
      const result = await client.decide({
        targetType:             isUrl(target) ? "url" : "domain",
        targetValue:            target,
        interactionKind:        "fetch",
        interactionMode:        "read_only",
        interactionSensitivity: "medium",
        policyProfile:          "balanced",
      });

      if (!result.ok) {
        const fallback = formatError(result.action, result.errorMessage);
        const errorReceipt = {
          receipt_id:            `rcpt_${randomBytes(8).toString("hex")}`,
          issued_at:             new Date().toISOString(),
          target:                { value: target, normalized: target },
          entropy0_decision:     fallback.action,
          action_taken,
          fetch_policy:          buildFetchPolicy(fallback.action, target),
          scores:                null,
          reason_codes:          fallback.reason_codes,
          uncertainty_state:     "high",
          requires_human_review: true,
          evaluation_error:      result.errorMessage,
          notes:                 notes ?? null,
          session_id:            session_id ?? null,
          agent_identifier:      process.env.ENTROPY0_AGENT_ID ?? null,
        };
        return { content: [{ type: "text" as const, text: JSON.stringify(errorReceipt, null, 2) }] };
      }

      const { response } = result;
      const receipt = {
        receipt_id:              `rcpt_${randomBytes(8).toString("hex")}`,
        issued_at:               new Date().toISOString(),
        target:                  response.target,
        entropy0_decision:       response.decision.recommended_action,
        action_taken,
        fetch_policy:            buildFetchPolicy(response.decision.recommended_action, response.target.normalized, response.scores.threat.score),
        scores: {
          trust:     response.scores.trust.score,
          threat:    response.scores.threat.score,
          deviation: response.scores.deviation.score,
        },
        reason_codes:            response.decision.reason_codes,
        primary_reason_codes:    response.decision.decision_rationale.primary_reason_codes,
        uncertainty_state:       response.uncertainty.state,
        requires_human_review:   response.uncertainty.requires_human_review,
        evaluation_valid_until:  response.validity.valid_until,
        notes:                   notes ?? null,
        session_id:              session_id ?? null,
        agent_identifier:        process.env.ENTROPY0_AGENT_ID ?? null,
        entropy0_request_id:     response.request_id,
      };

      return { content: [{ type: "text" as const, text: JSON.stringify(receipt, null, 2) }] };
    },
  );
}
