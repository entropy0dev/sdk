import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  McpConfigError,
  UNDERIVABLE_MESSAGE,
  parseMcpConfig,
  type ConfigEntry,
} from "../src/mcp-config";

function server(entries: ConfigEntry[], name: string) {
  const entry = entries.find((item) => item.kind === "server" && item.server.server === name);
  assert.ok(entry && entry.kind === "server", `expected derived server ${name}`);
  return entry.server;
}

function issue(entries: ConfigEntry[], name: string) {
  const entry = entries.find((item) => item.kind === "issue" && item.server === name);
  assert.ok(entry && entry.kind === "issue", `expected issue for ${name}`);
  return entry;
}

describe("parseMcpConfig", () => {
  it("derives an npm package from npx args and ignores path arguments", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        filesystem: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp/projects"],
          env: { ENTROPY0_API_KEY: "sk_ent0_secret", TOKEN: "supersecret" },
        },
      },
    });
    const derived = server(entries, "filesystem");
    assert.deepEqual(derived, {
      server: "filesystem",
      package: "npm:@modelcontextprotocol/server-filesystem",
    });
    const blob = JSON.stringify(entries);
    assert.equal(blob.includes("sk_ent0_secret"), false);
    assert.equal(blob.includes("supersecret"), false);
    assert.equal(blob.includes("command"), false);
  });

  it("strips an npm version and reads a full path to npx", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        pinned: {
          command: "/usr/local/bin/npx",
          args: ["--yes", "@scope/pkg@1.2.3"],
        },
      },
    });
    assert.equal(server(entries, "pinned").package, "npm:@scope/pkg");
  });

  it("uses --package instead of the following command", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        wrapped: {
          command: "npx",
          args: ["-p", "@scope/cli", "-c", "node server.js"],
        },
      },
    });
    assert.equal(server(entries, "wrapped").package, "npm:@scope/cli");
  });

  it("does not treat a flag value as the package name", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        flagged: {
          command: "npx",
          args: ["-y", "@scope/pkg", "--token", "sekret"],
        },
      },
    });
    const derived = server(entries, "flagged");
    assert.equal(derived.package, "npm:@scope/pkg");
    assert.equal(JSON.stringify(derived).includes("sekret"), false);
  });

  it("derives pypi packages from uvx, uv tool run, and python -m", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        git: { command: "uvx", args: ["mcp-server-git==1.2.3"] },
        time: { command: "uv", args: ["tool", "run", "mcp-server-time"] },
        extras: { command: "uvx", args: ["weather[cli]>=1"] },
        mod: { command: "python3", args: ["-m", "mcp_server_fetch", "--extra"] },
        script: { command: "python", args: ["server.py"] },
      },
    });
    assert.equal(server(entries, "git").package, "pypi:mcp-server-git");
    assert.equal(server(entries, "time").package, "pypi:mcp-server-time");
    assert.equal(server(entries, "extras").package, "pypi:weather");
    assert.equal(server(entries, "mod").package, "pypi:mcp_server_fetch");
    assert.equal(issue(entries, "script").message, UNDERIVABLE_MESSAGE);
  });

  it("derives pnpm, yarn, and bunx packages", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        pnpm: { command: "pnpm", args: ["dlx", "@scope/name"] },
        yarn: { command: "yarn", args: ["dlx", "plain-pkg"] },
        bun: { command: "bunx", args: ["other-pkg"] },
      },
    });
    assert.equal(server(entries, "pnpm").package, "npm:@scope/name");
    assert.equal(server(entries, "yarn").package, "npm:plain-pkg");
    assert.equal(server(entries, "bun").package, "npm:other-pkg");
  });

  it("derives a repository from github: and owner/repo specifiers", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        gh: { command: "npx", args: ["-y", "github:entropy0dev/sdk"] },
        short: { command: "npx", args: ["-y", "entropy0dev/sdk"] },
        file: { command: "npx", args: ["-y", "build/index.js"] },
      },
    });
    assert.equal(server(entries, "gh").repository, "https://github.com/entropy0dev/sdk");
    assert.equal(server(entries, "short").repository, "https://github.com/entropy0dev/sdk");
    assert.equal(issue(entries, "file").message, UNDERIVABLE_MESSAGE);
  });

  it("derives a remote url and keeps a package when both are present", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        remote: { url: "https://mcp.example.com/mcp" },
        both: {
          command: "npx",
          args: ["-y", "@scope/pkg"],
          url: "https://mcp.example.com/sse",
        },
        legacy: { httpUrl: "https://legacy.example.com/mcp" },
      },
    });
    assert.deepEqual(server(entries, "remote"), {
      server: "remote",
      url: "https://mcp.example.com/mcp",
    });
    assert.deepEqual(server(entries, "both"), {
      server: "both",
      url: "https://mcp.example.com/sse",
      package: "npm:@scope/pkg",
    });
    assert.equal(server(entries, "legacy").url, "https://legacy.example.com/mcp");
  });

  it("splits a command string when args are omitted", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        inline: { command: 'npx -y @scope/pkg "/path with spaces"' },
      },
    });
    assert.equal(server(entries, "inline").package, "npm:@scope/pkg");
  });

  it("reports local and unsupported commands without a target", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        local: { command: "node", args: ["build/index.js"] },
        docker: { command: "docker", args: ["run", "-i", "--rm", "mcp/server"] },
        badUrl: { url: "ftp://files.example.com/mcp" },
        badArgs: { command: "npx", args: ["-y", 1] },
      },
    });
    assert.equal(issue(entries, "local").message, UNDERIVABLE_MESSAGE);
    assert.equal(issue(entries, "docker").message, UNDERIVABLE_MESSAGE);
    assert.match(issue(entries, "badUrl").message, /http\(s\) URL/);
    assert.match(issue(entries, "badArgs").message, /args must be an array of strings/);
  });

  it("accepts the VS Code servers map and prefers mcpServers when both exist", () => {
    const vscode = parseMcpConfig({
      servers: {
        git: { type: "stdio", command: "uvx", args: ["mcp-server-git"] },
      },
    });
    assert.equal(server(vscode, "git").package, "pypi:mcp-server-git");

    const both = parseMcpConfig({
      mcpServers: { chosen: { url: "https://chosen.example/mcp" } },
      servers: { ignored: { url: "https://ignored.example/mcp" } },
    });
    assert.equal(both.length, 1);
    assert.equal(server(both, "chosen").url, "https://chosen.example/mcp");
  });

  it("rejects configs that are not an MCP server map", () => {
    assert.throws(() => parseMcpConfig(null), McpConfigError);
    assert.throws(() => parseMcpConfig([]), McpConfigError);
    assert.throws(() => parseMcpConfig({ servers: [] }), McpConfigError);
    assert.throws(() => parseMcpConfig({ mcpServers: {} }), /no entries/);
    assert.throws(() => parseMcpConfig({ name: "not-a-config" }), /mcpServers/);
  });

  it("preserves server order", () => {
    const entries = parseMcpConfig({
      mcpServers: {
        b: { url: "https://b.example/mcp" },
        a: { url: "https://a.example/mcp" },
      },
    });
    assert.deepEqual(entries.map((entry) => entry.kind === "server" ? entry.server.server : entry.server), ["b", "a"]);
  });
});
