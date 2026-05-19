import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Entropy0Client } from "../client";
import { formatDecision, formatError, toContent } from "../format";

const INTERACTION_KINDS = ["navigate", "fetch", "enrich", "download_file", "submit_credentials", "initiate_payment"] as const;
const INTERACTION_MODES = ["read_only", "transactional", "privileged"] as const;
const INTERACTION_SENS  = ["low", "medium", "high", "critical"] as const;
const POLICY_PROFILES   = ["open", "balanced", "strict", "critical"] as const;

const sharedInteractionParams = {
  interaction_kind: z
    .enum(INTERACTION_KINDS)
    .default("fetch")
    .describe("What the agent intends to do with this target"),
  interaction_mode: z
    .enum(INTERACTION_MODES)
    .default("read_only")
    .describe("Privilege level of the operation"),
  interaction_sensitivity: z
    .enum(INTERACTION_SENS)
    .default("medium")
    .describe("Sensitivity of the data context around this interaction"),
  policy_profile: z
    .enum(POLICY_PROFILES)
    .default("balanced")
    .describe("Enforcement strictness: open / balanced / strict / critical"),
};

export function registerDecideTools(server: McpServer, client: Entropy0Client): void {
  server.tool(
    "entropy0_decide_url",
    "Evaluate whether an agent should proceed with a URL before fetching, navigating, " +
    "downloading, or submitting credentials to it. " +
    "Use this before any agent fetches, summarises, cites, downloads, or follows a URL. " +
    "Returns a stable decision object: action (proceed / proceed_with_caution / sandbox / " +
    "escalate_to_human / deny), scores, reason codes, fetch policy, and explanation.",
    {
      url: z.string().describe("Full URL to evaluate (e.g. https://example.com/path?q=1)"),
      ...sharedInteractionParams,
    },
    async (params) => {
      const result = await client.decide({
        targetType:             "url",
        targetValue:            params.url,
        interactionKind:        params.interaction_kind,
        interactionMode:        params.interaction_mode,
        interactionSensitivity: params.interaction_sensitivity,
        policyProfile:          params.policy_profile,
      });

      return toContent(
        result.ok
          ? formatDecision(result.response)
          : formatError(result.action, result.errorMessage),
      );
    },
  );

  server.tool(
    "entropy0_decide_domain",
    "Evaluate a domain's trust posture before any agent interaction with it. " +
    "Use for domain-level checks where full URL path context is not needed — " +
    "for example before adding a domain to an allowlist, before connecting to an API on that domain, " +
    "or before resolving it in a multi-step workflow. " +
    "Returns the same stable decision shape as entropy0_decide_url.",
    {
      domain: z.string().describe("Domain name to evaluate (e.g. example.com)"),
      ...sharedInteractionParams,
    },
    async (params) => {
      const result = await client.decide({
        targetType:             "domain",
        targetValue:            params.domain,
        interactionKind:        params.interaction_kind,
        interactionMode:        params.interaction_mode,
        interactionSensitivity: params.interaction_sensitivity,
        policyProfile:          params.policy_profile,
      });

      return toContent(
        result.ok
          ? formatDecision(result.response)
          : formatError(result.action, result.errorMessage),
      );
    },
  );
}
