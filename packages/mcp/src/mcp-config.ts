/**
 * Read a standard MCP client config and derive a package, URL, or repository
 * for each server. This module only inspects JSON. It does not spawn processes
 * or open network connections.
 */

export const UNDERIVABLE_MESSAGE =
  "Could not derive a package or url from command/args. This check does not launch MCP servers.";

export type DerivedServer = {
  /** Key from the config map. This is not an official MCP registry name. */
  server: string;
  url?: string;
  /** Registry-qualified package: npm:@scope/name or pypi:name. */
  package?: string;
  repository?: string;
};

export type ConfigEntry =
  | { kind: "server"; server: DerivedServer }
  | { kind: "issue"; server: string; message: string };

export class McpConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpConfigError";
  }
}

const NPM_COMMANDS = new Set(["npx", "npm", "pnpm", "yarn", "bunx", "bun"]);
const PYPI_COMMANDS = new Set(["uvx", "uv", "pipx", "pip", "python", "python3", "py"]);

const NPM_BOOLEAN = new Set([
  "-y", "--yes",
  "-q", "--quiet",
  "--no",
  "--offline",
  "--prefer-offline",
  "--prefer-online",
  "--ignore-existing",
  "--no-install",
  "--shell",
  "-s",
]);

const NPM_VALUE = new Set([
  "-p", "--package",
  "-c", "--call",
  "--registry",
  "--cache",
  "--userconfig",
  "--prefix",
  "--node-options",
  "--npm",
  "--loglevel",
]);

const PYPI_BOOLEAN = new Set([
  "-q", "--quiet",
  "--offline",
  "--no-cache",
  "--refresh",
  "--isolated",
]);

const PYPI_VALUE = new Set([
  "--from",
  "--with",
  "--python",
  "-p",
  "--index-url",
  "--extra-index-url",
  "--find-links",
  "--with-editable",
  "--directory",
  "--index",
]);

const FILE_EXT = /\.(js|mjs|cjs|ts|tsx|jsx|py|sh|json|wasm|exe|cmd|bat)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function commandBase(command: string): string {
  const file = command.trim().split(/[/\\]/).pop() ?? command.trim();
  return file.replace(/\.(cmd|exe|bat)$/i, "").toLowerCase();
}

function splitCommand(input: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(input)) !== null) {
    out.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  return out.filter((part) => part.length > 0);
}

function flagValue(args: readonly string[], names: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    for (const name of names) {
      if (arg === name) return args[i + 1];
      if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
    }
  }
  return undefined;
}

function positionals(
  args: readonly string[],
  booleanFlags: ReadonlySet<string>,
  valueFlags: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    if (arg === "--") {
      out.push(...args.slice(i + 1).filter((item) => item.length > 0));
      break;
    }
    if (arg.startsWith("-")) {
      if (arg.includes("=")) continue;
      if (valueFlags.has(arg)) {
        i += 1;
        continue;
      }
      if (booleanFlags.has(arg)) continue;
      // Unknown flag: skip a following value so a token like a secret is not
      // treated as the package name. Known booleans (for example -y) are listed above.
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("-")) i += 1;
      continue;
    }
    out.push(arg);
  }
  return out;
}

function looksLikePath(token: string): boolean {
  return (
    token.startsWith(".") ||
    token.startsWith("/") ||
    token.startsWith("~") ||
    token.includes("\\") ||
    /^[A-Za-z]:[\\/]/.test(token) ||
    FILE_EXT.test(token)
  );
}

function looksLikeNpmPackage(token: string): boolean {
  if (token.startsWith("@")) {
    return /^@[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?:@[^/\s]+)?$/.test(token);
  }
  if (looksLikePath(token) || token.includes("/") || token.includes(":")) return false;
  return /^[A-Za-z0-9._-]+(?:@[^/\s]+)?$/.test(token);
}

function stripNpmVersion(spec: string): string {
  if (spec.startsWith("@")) {
    const slash = spec.indexOf("/");
    if (slash === -1) return spec;
    const at = spec.indexOf("@", slash + 1);
    return at === -1 ? spec : spec.slice(0, at);
  }
  const at = spec.indexOf("@");
  return at === -1 ? spec : spec.slice(0, at);
}

function qualifyNpm(spec: string): string | undefined {
  let raw = spec.trim();
  if (raw.startsWith("npm:")) raw = raw.slice(4);
  if (raw.startsWith("pypi:")) return `pypi:${normalizePypiName(raw.slice(5))}`;
  if (!looksLikeNpmPackage(raw)) return undefined;
  const name = stripNpmVersion(raw);
  return name ? `npm:${name}` : undefined;
}

function normalizePypiName(spec: string): string {
  let name = spec.trim();
  name = name.split(/\s+/)[0] ?? name;
  name = name.split("[")[0] ?? name;
  name = name.split("@")[0] ?? name;
  name = name.split(/[=<>!~]/)[0] ?? name;
  return name.trim();
}

function looksLikePypi(token: string): boolean {
  if (looksLikePath(token) || token.includes("/") || token.includes(":")) return false;
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(normalizePypiName(token));
}

function qualifyPypi(spec: string): string | undefined {
  let raw = spec.trim();
  if (raw.startsWith("pypi:")) raw = raw.slice(5);
  if (raw.startsWith("npm:")) return qualifyNpm(raw);
  if (!looksLikePypi(raw)) return undefined;
  const name = normalizePypiName(raw);
  return name ? `pypi:${name}` : undefined;
}

function asRepository(token: string): string | undefined {
  const github = /^github:([^/\s]+)\/([^/\s#]+)/.exec(token);
  if (github) return `https://github.com/${github[1]}/${github[2]}`;

  const gitlab = /^gitlab:([^/\s]+)\/([^/\s#]+)/.exec(token);
  if (gitlab) return `https://gitlab.com/${gitlab[1]}/${gitlab[2]}`;

  if (/^https?:\/\/(www\.)?github\.com\//i.test(token)) {
    try {
      const url = new URL(token);
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length >= 2 && parts[0] && parts[1]) {
        return `https://github.com/${parts[0]}/${parts[1]}`;
      }
    } catch {
      return undefined;
    }
  }

  // npx owner/repo installs from GitHub. A path or file is not a repository.
  if (
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(token) &&
    !token.startsWith("@") &&
    !FILE_EXT.test(token)
  ) {
    return `https://github.com/${token}`;
  }
  return undefined;
}

function httpUrl(value: string): string | undefined {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return trimmed;
  } catch {
    return undefined;
  }
}

function deriveNpm(base: string, args: readonly string[]): { package?: string; repository?: string } {
  let rest = [...args];
  if (
    (base === "npm" || base === "pnpm" || base === "yarn" || base === "bun") &&
    rest[0] &&
    ["exec", "x", "dlx"].includes(rest[0])
  ) {
    rest = rest.slice(1);
  }

  const flagged = flagValue(rest, ["-p", "--package"]);
  if (flagged) {
    const repo = asRepository(flagged);
    if (repo && !looksLikeNpmPackage(flagged)) return { repository: repo };
    const pkg = qualifyNpm(flagged);
    if (pkg) return { package: pkg };
  }

  let repository: string | undefined;
  let pkg: string | undefined;
  for (const token of positionals(rest, NPM_BOOLEAN, NPM_VALUE)) {
    if (!looksLikeNpmPackage(token)) {
      const repo = asRepository(token);
      if (repo) repository ??= repo;
      continue;
    }
    pkg = qualifyNpm(token);
    if (pkg) break;
  }
  return { package: pkg, repository };
}

function derivePythonModule(args: readonly string[]): { package?: string } {
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== "-m") continue;
    const mod = args[i + 1];
    if (!mod || mod.startsWith("-")) continue;
    if (/^[A-Za-z_][\w.]*$/.test(mod)) return { package: `pypi:${mod}` };
  }
  return {};
}

function derivePypi(base: string, args: readonly string[]): { package?: string } {
  if (base === "python" || base === "python3" || base === "py") {
    return derivePythonModule(args);
  }

  let rest = [...args];
  if (base === "uv") {
    if (rest[0] === "tool") rest = rest.slice(1);
    if (rest[0] === "run" || rest[0] === "x") rest = rest.slice(1);
  }
  if (base === "pipx" && (rest[0] === "run" || rest[0] === "install")) {
    rest = rest.slice(1);
  }
  if (base === "pip" && rest[0] === "install") rest = rest.slice(1);

  const from = flagValue(rest, ["--from"]);
  if (from) {
    const pkg = qualifyPypi(from);
    if (pkg) return { package: pkg };
  }

  for (const token of positionals(rest, PYPI_BOOLEAN, PYPI_VALUE)) {
    const pkg = qualifyPypi(token);
    if (pkg) return { package: pkg };
  }
  return {};
}

function deriveFromCommand(command: string, args: readonly string[]): { package?: string; repository?: string } {
  const base = commandBase(command);
  if (NPM_COMMANDS.has(base)) return deriveNpm(base, args);
  if (PYPI_COMMANDS.has(base)) return derivePypi(base, args);
  return {};
}

function readArgs(value: unknown): { args: string[] } | { error: string } {
  if (value === undefined) return { args: [] };
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    return { error: "args must be an array of strings" };
  }
  return { args: value };
}

export function deriveServerTarget(entry: unknown): { ok: true; target: Omit<DerivedServer, "server"> } | { ok: false; message: string } {
  if (!isRecord(entry)) {
    return { ok: false, message: "Server entry must be an object with command/args or url" };
  }

  let url: string | undefined;
  if (entry.url !== undefined || entry.httpUrl !== undefined) {
    const raw = entry.url !== undefined ? entry.url : entry.httpUrl;
    if (typeof raw !== "string") {
      return { ok: false, message: "Remote url must be an http(s) URL" };
    }
    url = httpUrl(raw);
    if (!url) return { ok: false, message: "Remote url must be an http(s) URL" };
  }

  let command: string | undefined;
  let args: string[] = [];
  if (entry.command !== undefined) {
    if (typeof entry.command !== "string" || entry.command.trim() === "") {
      return { ok: false, message: "command must be a string" };
    }
    command = entry.command.trim();
    const parsedArgs = readArgs(entry.args);
    if ("error" in parsedArgs) return { ok: false, message: parsedArgs.error };
    args = parsedArgs.args;
    if (args.length === 0 && /\s/.test(command)) {
      const parts = splitCommand(command);
      command = parts[0];
      args = parts.slice(1);
    }
  }

  const derived = command ? deriveFromCommand(command, args) : {};
  const target: Omit<DerivedServer, "server"> = {};
  if (url) target.url = url;
  if (derived.package) target.package = derived.package;
  if (derived.repository) target.repository = derived.repository;

  if (!target.url && !target.package && !target.repository) {
    return { ok: false, message: UNDERIVABLE_MESSAGE };
  }
  return { ok: true, target };
}

function mapOf(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  return value;
}

export function parseMcpConfig(value: unknown): ConfigEntry[] {
  if (!isRecord(value)) {
    throw new McpConfigError("MCP config must be a JSON object");
  }

  const hasMcpServers = Object.prototype.hasOwnProperty.call(value, "mcpServers");
  const hasServers = Object.prototype.hasOwnProperty.call(value, "servers");
  const source = hasMcpServers ? value.mcpServers : hasServers ? value.servers : undefined;
  if (source === undefined) {
    throw new McpConfigError("MCP config must contain an mcpServers (or servers) object");
  }
  const servers = mapOf(source);
  if (!servers) {
    throw new McpConfigError("MCP config must contain an mcpServers (or servers) object");
  }

  const entries = Object.entries(servers);
  if (entries.length === 0) {
    throw new McpConfigError("mcpServers has no entries");
  }

  return entries.map(([server, entry]) => {
    const derived = deriveServerTarget(entry);
    if (!derived.ok) return { kind: "issue", server, message: derived.message };
    return { kind: "server", server: { server, ...derived.target } };
  });
}
