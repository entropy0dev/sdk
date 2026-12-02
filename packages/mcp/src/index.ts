#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server";
import { runCheckCli } from "./cli";

export { createServer } from "./server";
export type { Entropy0Client, FailMode } from "./client";
export type {
  DecideResponse,
  FetchPolicy,
  McpBlock,
  McpDecideResponse,
  McpVerdict,
  RecommendedAction,
} from "./types";
export type { McpDecisionOutput, StableDecisionOutput } from "./format";

function main() {
  const apiKey = process.env.ENTROPY0_API_KEY;
  if (!apiKey) {
    console.error("ENTROPY0_API_KEY environment variable is required");
    process.exit(1);
  }

  const baseUrl = process.env.ENTROPY0_API_URL;
  const server    = createServer(apiKey, baseUrl);
  const transport = new StdioServerTransport();

  server.connect(transport).catch((err: unknown) => {
    console.error("Failed to start entropy0 MCP server:", err);
    process.exit(1);
  });
}

if (process.argv[2] === "check") {
  runCheckCli(process.argv.slice(3)).then(
    (code) => {
      process.exit(code);
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(2);
    },
  );
} else {
  main();
}
