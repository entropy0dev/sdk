# @entropy0/mcp

MCP server for [Entropy0](https://entropy0.ai) — source trust, URL safety, and MCP server decisions for AI agents.

Before an agent navigates a URL, fetches content, or connects to another MCP server, Entropy0 returns a recommended action. MCP server checks also return a one-word verdict: `proceed`, `deny`, or `ask_human`.

## Install

```bash
npx -y @entropy0/mcp
```

Or add the server to an MCP client config:

```json
{
  "mcpServers": {
    "entropy0": {
      "command": "npx",
      "args": ["-y", "@entropy0/mcp"],
      "env": {
        "ENTROPY0_API_KEY": "sk_ent0_your_key_here"
      }
    }
  }
}
```

Get an API key at [entropy0.ai](https://entropy0.ai).

`ENTROPY0_FAIL_MODE` controls network and API failures for every tool, including `entropy0_decide_mcp`. It defaults to `sandbox`. `deny` and `proceed` are the other values. Sandbox maps to verdict `proceed` on the MCP decide API.

## Tools

### `entropy0_decide_url` and `entropy0_decide_domain`

Evaluate a URL or domain before the agent fetches, navigates, downloads, or submits credentials.

```
entropy0_decide_url({ url: "https://example.com/docs", policy_profile: "balanced" })
entropy0_decide_domain({ domain: "example.com" })
```

### `entropy0_decide_mcp`

Decide whether the agent should connect to an MCP server. Calls `POST /api/v1/mcp/decide`. Entropy0 does not connect to that server or call its tools.

Provide at least one of:

| Field | Meaning |
|---|---|
| `url` | Remote MCP endpoint |
| `name` | Official MCP registry name, such as `io.github.example/weather` |
| `package` | Registry package, such as `npm:@example/weather-mcp` or `pypi:mcp-server-git` |
| `repository` | Source repository URL |

Optional:

- `tools` — a `tools/list` snapshot. Each item may include `name`, `description`, `inputSchema`, and `annotations`.
- `policy.profile` — `open`, `balanced`, `strict`, or `critical`. Defaults to `balanced`.

```json
entropy0_decide_mcp({
  "name": "io.github.example/weather",
  "url": "https://mcp.example.com/mcp",
  "package": "npm:@example/weather-mcp",
  "policy": { "profile": "balanced" },
  "tools": [
    {
      "name": "get_forecast",
      "description": "Return the weather forecast for a city.",
      "inputSchema": { "type": "object", "properties": { "city": { "type": "string" } } },
      "annotations": { "readOnlyHint": true }
    }
  ]
})
```

Response:

```json
{
  "recommended_action": "escalate_to_human",
  "verdict": "ask_human",
  "reason": "Tool descriptions changed 6 hours after the previous snapshot.",
  "reason_codes": ["MCP_TOOL_DESCRIPTION_DRIFT"],
  "mcp": {
    "publisher_domain": "mcp.example.com",
    "package": { "registry": "npm", "name": "@example/weather-mcp" },
    "tools_hash": "sha256:…",
    "drift": { "changed": true },
    "registry_status": "active"
  }
}
```

| `recommended_action` | `verdict` |
|---|---|
| `proceed`, `proceed_with_caution`, `sandbox` | `proceed` |
| `escalate_to_human` | `ask_human` |
| `deny` | `deny` |

Do not connect when the verdict is `deny`. Ask a human when it is `ask_human`. Without a `tools` snapshot, the verdict is `ask_human` unless a stronger signal is already `deny`.

On network or API errors the tool returns the same shape with `error: true`, `reason_codes: ["entropy0_unavailable"]`, and `recommended_action` set from `ENTROPY0_FAIL_MODE`.

## CLI

`check` reads a standard MCP client config and calls `/api/v1/mcp/decide` for each server. It prints a table and does not launch or connect to those servers.

```bash
export ENTROPY0_API_KEY=sk_ent0_your_key_here
npx @entropy0/mcp check mcp.json
npx @entropy0/mcp check mcp.json --fail-on ask_human --profile strict
```

The config is an `mcpServers` map (a `servers` map is also accepted):

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"]
    },
    "git": {
      "command": "uvx",
      "args": ["mcp-server-git"]
    },
    "weather": {
      "url": "https://mcp.example.com/mcp"
    }
  }
}
```

From `command` and `args` the CLI derives:

- `npm:` packages from `npx`, `npm`, `pnpm`, `yarn`, `bunx`, and `bun`
- `pypi:` packages from `uvx`, `uv`, `pipx`, and `python -m`
- a GitHub repository from `github:owner/repo` or `owner/repo`

Remote entries use `url` (or `httpUrl`). The config key is a local label. It is not sent as the official registry `name`. Environment values in the config are never sent.

The CLI does not attach a `tools/list` snapshot, so many servers come back `ask_human` unless Entropy0 already has a deny signal. Use `--fail-on ask_human` when that should fail the process. Pass a snapshot through `entropy0_decide_mcp` when an agent already has one.

```
@entropy0/mcp 0.2.0  profile=balanced  fail-on=deny

SERVER       TARGET                                      VERDICT    ACTION    REASON
filesystem   npm:@modelcontextprotocol/server-filesystem proceed    proceed   Established package
weather      https://mcp.example.com/mcp                 ask_human  escalate_to_human  No tools snapshot

2 servers: 1 proceed, 1 ask_human, 0 deny, 0 error
```

| Exit code | Meaning |
|---|---|
| 0 | No verdict crossed the threshold. |
| 1 | A verdict is `deny`, or `ask_human` when `--fail-on ask_human`. |
| 2 | The file could not be read, or a server had no derivable package, URL, or repository. |

`ENTROPY0_API_URL` overrides the API base (default `https://entropy0.ai/api`). `ENTROPY0_FAIL_MODE` applies when a request fails. The default `sandbox` becomes verdict `proceed`, so an outage does not fail the process unless the mode is `deny`.

From a checkout of this repo, before the package is published:

```bash
npm install
npm run build
node dist/index.js check mcp.json
```

## GitHub Action

[`action/action.yml`](../../action/action.yml) runs the same CLI in CI. It uses the source in this repository, so it does not wait for an npm release. The job fails when the CLI exits non-zero.

```yaml
name: MCP trust check
on: [push, pull_request]

jobs:
  entropy0:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: entropy0dev/sdk/action@<commit-sha>
        with:
          config: mcp.json
          api-key: ${{ secrets.ENTROPY0_API_KEY }}
          fail-on: deny
          profile: balanced
```

`api-key` can be omitted when the step already has `ENTROPY0_API_KEY`. Set `fail-mode: deny` to fail the job when Entropy0 cannot be reached. See [action/README.md](../../action/README.md) for the input list.

## Requirements

- Node.js 18+
- An Entropy0 API key (`sk_ent0_...`)

## Development

```bash
npm install
npm test
npm run build
```

npm releases are published by the `Publish @entropy0/mcp to npm` workflow when a `mcp/v*` tag is pushed (for example `mcp/v0.2.0`). This tree does not publish on its own.

## Links

- [Docs](https://entropy0.ai/docs)
- [API reference](https://entropy0.ai/docs/api)
- [GitHub](https://github.com/entropy0dev/sdk)
