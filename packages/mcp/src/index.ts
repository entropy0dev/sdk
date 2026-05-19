#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server";

export { createServer } from "./server";
export type { Entropy0Client, FailMode } from "./client";
export type { DecideResponse, FetchPolicy, RecommendedAction } from "./types";
export type { StableDecisionOutput } from "./format";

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

main();
