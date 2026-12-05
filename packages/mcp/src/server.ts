import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createClient } from "./client";
import { registerDecideTools } from "./tools/decide";
import { registerDecideMcpTool } from "./tools/decide-mcp";
import { registerFetchPolicyTool } from "./tools/fetch-policy";
import { registerTrustReceiptTool } from "./tools/trust-receipt";
import { registerExplainTool } from "./tools/explain";
import { registerFilterUrlsTool } from "./tools/filter-urls";

export function createServer(apiKey: string, baseUrl?: string): McpServer {
  const server = new McpServer({
    name: "entropy0",
    version: "0.2.0",
  });

  const client = createClient(apiKey, baseUrl);

  registerDecideTools(server, client);
  registerDecideMcpTool(server, client);
  registerFetchPolicyTool(server, client);
  registerTrustReceiptTool(server, client);
  registerExplainTool(server, client);
  registerFilterUrlsTool(server, client);

  return server;
}
