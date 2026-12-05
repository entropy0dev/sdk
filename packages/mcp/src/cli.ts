import { readFileSync, writeSync } from "node:fs";
import path from "node:path";
import type { ConfigEntry, DerivedServer } from "./mcp-config";
import { McpConfigError, parseMcpConfig } from "./mcp-config";
import { createClient, resolveFailMode } from "./client";
import { formatMcpError, toMcpDecisionOutput } from "./format";
import type { McpDecideParams, McpDecideResult, PolicyProfile } from "./types";
import { exitCodeForVerdicts, parseFailOn, type FailOn, type RowVerdict } from "./verdict";

export const CHECK_HELP = `Usage: entropy0-mcp check <mcp.json> [--fail-on deny|ask_human] [--profile open|balanced|strict|critical]

Read an MCP client config, derive each server's package or URL, and call
POST /api/v1/mcp/decide. Does not launch or connect to the configured servers.

Exit 0 when every checked server is allowed by the fail-on threshold.
Exit 1 when any verdict is deny, or ask_human when --fail-on ask_human.
Exit 2 when the config cannot be read or a server has no derivable target.

Without a tools/list snapshot the API often returns ask_human unless a
stronger signal is already deny. Pass --fail-on ask_human to fail on those.

Environment:
  ENTROPY0_API_KEY    Required API key
  ENTROPY0_API_URL    API base (default https://entropy0.ai/api)
  ENTROPY0_FAIL_MODE  sandbox (default) | deny | proceed
                      Used only when the API call fails
`;

const PROFILES = new Set<PolicyProfile>(["open", "balanced", "strict", "critical"]);

export type CheckArgs = {
  configPath: string;
  failOn: FailOn;
  profile: PolicyProfile;
};

export type ParsedCheckArgs =
  | { ok: true; help: true }
  | { ok: true; args: CheckArgs }
  | { ok: false; message: string };

export type CheckRow = {
  server: string;
  target: string;
  verdict: RowVerdict;
  action: string;
  reason: string;
  reasonCodes: string[];
};

function takeValue(argv: readonly string[], index: number, flag: string): { value: string } | { error: string } {
  const inline = argv[index]?.includes("=") ? argv[index]?.slice(flag.length + 1) : undefined;
  if (inline !== undefined) {
    if (inline === "") return { error: `${flag} requires a value` };
    return { value: inline };
  }
  const next = argv[index + 1];
  if (!next || next.startsWith("-")) return { error: `${flag} requires a value` };
  return { value: next };
}

export function parseCheckArgs(argv: readonly string[]): ParsedCheckArgs {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    if (argv.length === 0) {
      return { ok: false, message: `Missing <mcp.json>\n\n${CHECK_HELP}` };
    }
    if (argv.includes("--help") || argv.includes("-h")) return { ok: true, help: true };
  }

  let configPath: string | undefined;
  let failOn: FailOn = "deny";
  let profile: PolicyProfile = "balanced";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--fail-on" || arg.startsWith("--fail-on=")) {
      const taken = takeValue(argv, i, "--fail-on");
      if ("error" in taken) return { ok: false, message: `${taken.error}\n\n${CHECK_HELP}` };
      const parsed = parseFailOn(taken.value);
      if (!parsed) {
        return { ok: false, message: `--fail-on must be deny or ask_human\n\n${CHECK_HELP}` };
      }
      failOn = parsed;
      if (!arg.startsWith("--fail-on=")) i += 1;
      continue;
    }
    if (arg === "--profile" || arg.startsWith("--profile=")) {
      const taken = takeValue(argv, i, "--profile");
      if ("error" in taken) return { ok: false, message: `${taken.error}\n\n${CHECK_HELP}` };
      if (!PROFILES.has(taken.value as PolicyProfile)) {
        return { ok: false, message: `--profile must be open, balanced, strict, or critical\n\n${CHECK_HELP}` };
      }
      profile = taken.value as PolicyProfile;
      if (!arg.startsWith("--profile=")) i += 1;
      continue;
    }
    if (arg.startsWith("-")) {
      return { ok: false, message: `Unknown option: ${arg}\n\n${CHECK_HELP}` };
    }
    if (configPath) {
      return { ok: false, message: `Unexpected argument: ${arg}\n\n${CHECK_HELP}` };
    }
    configPath = arg;
  }

  if (!configPath) return { ok: false, message: `Missing <mcp.json>\n\n${CHECK_HELP}` };
  return { ok: true, args: { configPath, failOn, profile } };
}

function targetLabel(server: DerivedServer): string {
  return server.package ?? server.url ?? server.repository ?? "—";
}

function paramsFor(server: DerivedServer, profile: PolicyProfile): McpDecideParams {
  return {
    url: server.url,
    package: server.package,
    repository: server.repository,
    policyProfile: profile,
  };
}

export async function evaluateConfig(options: {
  entries: readonly ConfigEntry[];
  failOn: FailOn;
  profile: PolicyProfile;
  decide: (params: McpDecideParams) => Promise<McpDecideResult>;
}): Promise<{ rows: CheckRow[]; exitCode: number; report: string }> {
  const rows = await Promise.all(options.entries.map(async (entry): Promise<CheckRow> => {
    if (entry.kind === "issue") {
      return {
        server: entry.server,
        target: "—",
        verdict: "error",
        action: "—",
        reason: entry.message,
        reasonCodes: [],
      };
    }

    try {
      const result = await options.decide(paramsFor(entry.server, options.profile));
      const output = toMcpDecisionOutput(result);
      return {
        server: entry.server.server,
        target: targetLabel(entry.server),
        verdict: output.verdict,
        action: output.recommended_action,
        reason: output.reason,
        reasonCodes: output.reason_codes,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const output = formatMcpError(resolveFailMode(), message);
      return {
        server: entry.server.server,
        target: targetLabel(entry.server),
        verdict: output.verdict,
        action: output.recommended_action,
        reason: output.reason,
        reasonCodes: output.reason_codes,
      };
    }
  }));

  const exitCode = exitCodeForVerdicts(rows.map((row) => row.verdict), options.failOn);
  const report = renderReport(rows, options.profile, options.failOn);
  return { rows, exitCode, report };
}

function clip(value: string, width: number): string {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= width) return flat;
  return `${flat.slice(0, Math.max(1, width - 1))}…`;
}

function renderReport(rows: readonly CheckRow[], profile: PolicyProfile, failOn: FailOn): string {
  const headers = ["SERVER", "TARGET", "VERDICT", "ACTION", "REASON"];
  const body = rows.map((row) => [
    row.server,
    row.target,
    row.verdict,
    row.action,
    row.reason,
  ]);
  const caps = [32, 64, 12, 22, 120];
  const widths = headers.map((header, index) => {
    const longest = body.reduce((max, cols) => Math.max(max, (cols[index] ?? "").length), header.length);
    return Math.min(longest, caps[index] ?? longest);
  });
  const line = (cols: string[]) => cols.map((col, index) => {
    const shown = clip(col, widths[index] ?? col.length);
    return index === cols.length - 1 ? shown : shown.padEnd(widths[index] ?? shown.length);
  }).join("  ");

  const counts = (verdict: RowVerdict) => rows.filter((row) => row.verdict === verdict).length;
  const noun = rows.length === 1 ? "server" : "servers";
  const summary = `${rows.length} ${noun}: ${counts("proceed")} proceed, ${counts("ask_human")} ask_human, ${counts("deny")} deny, ${counts("error")} error`;
  const version = readPackageVersion();
  const header = `${version ? `@entropy0/mcp ${version}  ` : ""}profile=${profile}  fail-on=${failOn}`;

  return [
    header,
    "",
    line(headers),
    ...body.map(line),
    "",
    summary,
    "",
  ].join("\n");
}

function readPackageVersion(): string | undefined {
  try {
    const pkgPath = path.join(__dirname, "..", "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
    return typeof pkg.version === "string" ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

function stdout(text: string): void {
  writeSync(1, text.endsWith("\n") ? text : `${text}\n`);
}

function stderr(text: string): void {
  writeSync(2, text.endsWith("\n") ? text : `${text}\n`);
}

export async function runCheckCli(argv: readonly string[]): Promise<number> {
  const parsed = parseCheckArgs(argv);
  if (!parsed.ok) {
    stderr(parsed.message.trimEnd());
    return 2;
  }
  if ("help" in parsed) {
    stdout(CHECK_HELP.trimEnd());
    return 0;
  }

  let text: string;
  try {
    text = readFileSync(parsed.args.configPath, "utf8").replace(/^\uFEFF/, "");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr(`Could not read ${parsed.args.configPath}: ${message}`);
    return 2;
  }

  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr(`Invalid JSON in ${parsed.args.configPath}: ${message}`);
    return 2;
  }

  let entries: ConfigEntry[];
  try {
    entries = parseMcpConfig(json);
  } catch (err) {
    stderr(err instanceof McpConfigError ? err.message : err instanceof Error ? err.message : String(err));
    return 2;
  }

  const apiKey = process.env.ENTROPY0_API_KEY;
  if (!apiKey) {
    stderr("ENTROPY0_API_KEY environment variable is required");
    return 2;
  }

  const client = createClient(apiKey, process.env.ENTROPY0_API_URL);
  const { report, exitCode } = await evaluateConfig({
    entries,
    failOn: parsed.args.failOn,
    profile: parsed.args.profile,
    decide: (params) => client.decideMcp(params),
  });
  stdout(report.trimEnd());
  return exitCode;
}
