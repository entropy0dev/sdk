import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Entropy0Client } from "../client";
import { toMcpContent, toMcpDecisionOutput } from "../format";
import type { McpToolSnapshot } from "../types";

const POLICY_PROFILES = ["open", "balanced", "strict", "critical"] as const;

const toolSnapshot = z.object({
  name: z.string().describe("Tool name from tools/list"),
  description: z.string().optional().describe("Tool description from tools/list"),
  inputSchema: z.record(z.unknown()).optional().describe("JSON Schema for the tool input"),
  annotations: z.record(z.unknown()).optional().describe("MCP tool annotations (readOnlyHint, destructiveHint, and others)"),
}).describe("One entry from a client-supplied tools/list snapshot");

export function missingMcpTargetMessage(input: {
  url?: string;
  name?: string;
  package?: string;
  repository?: string;
}): string | undefined {
  const present = [input.url, input.name, input.package, input.repository].some(
    (value) => typeof value === "string" && value.trim() !== "",
  );
  if (!present) return "Provide at least one of url, name, package, or repository.";
  return undefined;
}

function trimmed(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const next = value.trim();
  return next === "" ? undefined : next;
}

export function registerDecideMcpTool(server: McpServer, client: Entropy0Client): void {
  server.tool(
    "entropy0_decide_mcp",
    "Decide whether an agent should connect to an MCP server before using it. " +
    "Call this with at least one of url, name (official MCP registry name), package (npm: or pypi:), or repository. " +
    "Pass tools when you already have a tools/list snapshot (name, description, inputSchema, annotations). " +
    "Entropy0 does not connect to the server or call its tools. " +
    "Returns recommended_action, verdict (proceed, deny, or ask_human), reason, reason_codes, and the mcp block. " +
    "Do not connect when verdict is deny. Ask a human when verdict is ask_human. " +
    "Sandbox and proceed_with_caution map to verdict proceed. escalate_to_human maps to ask_human. " +
    "On network or API failure the result follows ENTROPY0_FAIL_MODE (default sandbox).",
    {
      url: z.string().optional().describe("Remote MCP endpoint, for example https://mcp.example.com/mcp"),
      name: z.string().optional().describe("Official MCP registry name, for example io.github.example/weather"),
      package: z.string().optional().describe("Package identifier, for example npm:@example/weather-mcp or pypi:mcp-server-git"),
      repository: z.string().optional().describe("Source repository, for example https://github.com/example/weather-mcp"),
      tools: z.array(toolSnapshot).optional().describe(
        "Client-supplied tools/list snapshot. Entropy0 does not connect to the MCP server to fetch this.",
      ),
      policy: z.object({
        profile: z.enum(POLICY_PROFILES).optional().describe("Enforcement strictness: open, balanced, strict, or critical"),
      }).optional().describe("Policy posture. profile defaults to balanced when omitted."),
    },
    async (params) => {
      const url = trimmed(params.url);
      const name = trimmed(params.name);
      const pkg = trimmed(params.package);
      const repository = trimmed(params.repository);
      const missing = missingMcpTargetMessage({ url, name, package: pkg, repository });
      if (missing) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: missing }],
        };
      }

      const tools: McpToolSnapshot[] | undefined = params.tools?.map((tool) => {
        const snapshot: McpToolSnapshot = { name: tool.name };
        if (tool.description !== undefined) snapshot.description = tool.description;
        if (tool.inputSchema !== undefined) snapshot.inputSchema = tool.inputSchema;
        if (tool.annotations !== undefined) snapshot.annotations = tool.annotations;
        return snapshot;
      });

      const result = await client.decideMcp({
        url,
        name,
        package: pkg,
        repository,
        tools,
        policyProfile: params.policy?.profile,
      });

      return toMcpContent(toMcpDecisionOutput(result));
    },
  );
}
