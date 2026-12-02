import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { evaluateConfig, parseCheckArgs } from "../src/cli";
import { parseMcpConfig } from "../src/mcp-config";
import type { McpDecideParams, McpDecideResult } from "../src/types";

const pkgRoot = path.resolve(__dirname, "..");

function runCli(args: string[], env: NodeJS.ProcessEnv = {}): ReturnType<typeof spawnSync> {
  const childEnv = { ...process.env, ...env };
  delete childEnv.ENTROPY0_API_KEY;
  delete childEnv.ENTROPY0_FAIL_MODE;
  delete childEnv.ENTROPY0_API_URL;
  Object.assign(childEnv, env);
  return spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", ...args], {
    cwd: pkgRoot,
    encoding: "utf8",
    env: childEnv,
  });
}

describe("parseCheckArgs", () => {
  it("defaults fail-on to deny and profile to balanced", () => {
    const parsed = parseCheckArgs(["mcp.json"]);
    assert.equal(parsed.ok, true);
    if (!parsed.ok || !("args" in parsed)) return;
    assert.deepEqual(parsed.args, {
      configPath: "mcp.json",
      failOn: "deny",
      profile: "balanced",
    });
  });

  it("accepts --fail-on ask_human and --profile", () => {
    const spaced = parseCheckArgs(["servers.json", "--fail-on", "ask_human", "--profile", "strict"]);
    assert.equal(spaced.ok, true);
    if (spaced.ok && "args" in spaced) {
      assert.equal(spaced.args.failOn, "ask_human");
      assert.equal(spaced.args.profile, "strict");
    }

    const inline = parseCheckArgs(["--fail-on=ask_human", "--profile=critical", "servers.json"]);
    assert.equal(inline.ok, true);
    if (inline.ok && "args" in inline) {
      assert.equal(inline.args.failOn, "ask_human");
      assert.equal(inline.args.profile, "critical");
      assert.equal(inline.args.configPath, "servers.json");
    }
  });

  it("rejects unknown fail-on values, unknown flags, and a missing path", () => {
    const badFail = parseCheckArgs(["mcp.json", "--fail-on", "proceed"]);
    assert.equal(badFail.ok, false);
    const badProfile = parseCheckArgs(["mcp.json", "--profile", "paranoid"]);
    assert.equal(badProfile.ok, false);
    const missing = parseCheckArgs([]);
    assert.equal(missing.ok, false);
    const help = parseCheckArgs(["--help"]);
    assert.equal(help.ok, true);
    if (help.ok) assert.equal("help" in help, true);
  });
});

describe("evaluateConfig", () => {
  const config = parseMcpConfig({
    mcpServers: {
      filesystem: {
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
        env: { TOKEN: "do-not-send" },
      },
      remote: { url: "https://mcp.example.com/mcp" },
      local: { command: "node", args: ["build/index.js"] },
    },
  });

  function decideFrom(verdicts: Record<string, string>): (
    params: McpDecideParams,
  ) => Promise<McpDecideResult> {
    return async (params) => {
      const key = params.package ?? params.url ?? params.repository ?? "";
      const verdict = verdicts[key] ?? "proceed";
      if (verdict === "deny") {
        return {
          ok: true,
          response: {
            decision: {
              recommended_action: "deny",
              verdict: "deny",
              reason: "blocked",
              reason_codes: ["MCP_DENY"],
            },
            mcp: { publisher_domain: "evil.example" },
          },
        };
      }
      if (verdict === "ask_human") {
        return {
          ok: true,
          response: {
            decision: {
              recommended_action: "escalate_to_human",
              verdict: "ask_human",
              reason: "no tools snapshot",
              reason_codes: ["MCP_TOOLS_UNAVAILABLE"],
            },
            mcp: { registry_status: "unknown" },
          },
        };
      }
      return {
        ok: true,
        response: {
          decision: {
            recommended_action: "proceed",
            verdict: "proceed",
            reason: "ok",
            reason_codes: [],
          },
          mcp: { publisher_domain: "example.com" },
        },
      };
    };
  }

  it("calls decide with package and url only, and does not send the config key or env", async () => {
    const calls: McpDecideParams[] = [];
    const result = await evaluateConfig({
      entries: config,
      failOn: "deny",
      profile: "strict",
      decide: async (params) => {
        calls.push(params);
        return decideFrom({})(params);
      },
    });

    assert.equal(result.exitCode, 2);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], {
      url: undefined,
      package: "npm:@modelcontextprotocol/server-filesystem",
      repository: undefined,
      policyProfile: "strict",
    });
    assert.equal(calls[1]?.url, "https://mcp.example.com/mcp");
    assert.equal(JSON.stringify(calls).includes("do-not-send"), false);
    assert.equal(calls.some((call) => call.name !== undefined), false);
    assert.equal(result.rows[2]?.verdict, "error");
    assert.match(result.report, /does not launch/);
    assert.match(result.report, /profile=strict/);
    assert.match(result.report, /fail-on=deny/);
  });

  it("exits 1 on deny and on ask_human when that threshold is selected", async () => {
    const denied = await evaluateConfig({
      entries: config,
      failOn: "deny",
      profile: "balanced",
      decide: decideFrom({ "https://mcp.example.com/mcp": "deny" }),
    });
    assert.equal(denied.exitCode, 1);
    assert.equal(denied.rows.find((row) => row.server === "remote")?.verdict, "deny");
    assert.deepEqual(denied.rows.find((row) => row.server === "remote")?.reasonCodes, ["MCP_DENY"]);

    const checkable = config.filter((entry) => entry.kind === "server");
    const askAllowed = await evaluateConfig({
      entries: checkable,
      failOn: "deny",
      profile: "balanced",
      decide: decideFrom({ "https://mcp.example.com/mcp": "ask_human" }),
    });
    assert.equal(askAllowed.exitCode, 0);

    const askFails = await evaluateConfig({
      entries: checkable,
      failOn: "ask_human",
      profile: "balanced",
      decide: decideFrom({ "https://mcp.example.com/mcp": "ask_human" }),
    });
    assert.equal(askFails.exitCode, 1);
  });

  it("exits 2 when the only problem is a server with no derivable target", async () => {
    const result = await evaluateConfig({
      entries: config.filter((entry) => entry.kind === "issue"),
      failOn: "deny",
      profile: "balanced",
      decide: async () => {
        throw new Error("decide should not be called");
      },
    });
    assert.equal(result.exitCode, 2);
  });
});

describe("check command process", () => {
  it("prints help and does not start the MCP server", () => {
    const result = runCli(["check", "--help"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Does not launch or connect/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /Failed to start/);
  });

  it("exits 2 for a missing config without requiring a server process", () => {
    const result = runCli(["check", "does-not-exist.json"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Could not read/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /Failed to start/);
  });

  it("does not execute configured commands", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "entropy0-mcp-"));
    const marker = path.join(dir, "spawned");
    const configPath = path.join(dir, "mcp.json");
    writeFileSync(configPath, JSON.stringify({
      mcpServers: {
        local: {
          command: process.execPath,
          args: ["-e", `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`],
        },
      },
    }));

    const result = runCli(["check", configPath], { ENTROPY0_API_KEY: "sk_ent0_test" });
    assert.equal(result.status, 2, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /does not launch/);
    assert.equal(existsSync(marker), false);
  });
});
