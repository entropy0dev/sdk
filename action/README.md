# Entropy0 MCP check

GitHub Action that reads an MCP client config, derives each server's package or URL, and calls Entropy0 `POST /api/v1/mcp/decide`. The job fails when any verdict is `deny`.

The action does not launch or connect to the servers in the config. It runs `packages/mcp/src/run-check.ts` from this repository, so it does not need `@entropy0/mcp` to be published to npm.

## Usage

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
```

Fail the job on `ask_human` as well:

```yaml
- uses: entropy0dev/sdk/action@<commit-sha>
  with:
    config: .cursor/mcp.json
    api-key: ${{ secrets.ENTROPY0_API_KEY }}
    fail-on: ask_human
    profile: strict
```

`api-key` can be omitted when `ENTROPY0_API_KEY` is already set on the step:

```yaml
- uses: entropy0dev/sdk/action@<commit-sha>
  with:
    config: mcp.json
  env:
    ENTROPY0_API_KEY: ${{ secrets.ENTROPY0_API_KEY }}
```

## Inputs

| Input | Default | Description |
|---|---|---|
| `config` | `mcp.json` | Path to an MCP client config. Relative paths are resolved from the workspace root. |
| `api-key` | | Entropy0 API key. Falls back to `ENTROPY0_API_KEY`. |
| `fail-on` | `deny` | `deny` fails only on deny. `ask_human` also fails on ask_human. |
| `profile` | `balanced` | Policy profile: `open`, `balanced`, `strict`, or `critical`. |
| `fail-mode` | | `ENTROPY0_FAIL_MODE` used when the API cannot be reached: `sandbox` (tool default), `deny`, or `proceed`. Empty keeps the environment value. |

## What it checks

Stdio servers are identified from `command` and `args` (`npx`/`npm` packages, `uvx`/`python -m` packages, `github:owner/repo`). Remote servers are identified from `url`. The local server name is not sent as an official MCP registry name.

The CLI does not attach a `tools/list` snapshot. Without that snapshot, Entropy0 often returns `ask_human` unless a stronger signal is already `deny`. Use `fail-on: ask_human` when that should fail CI.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No verdict crossed `fail-on`. |
| 1 | A verdict is `deny`, or `ask_human` when `fail-on` is `ask_human`. |
| 2 | The config could not be read, or a server had no derivable package or URL. |

Network and HTTP failures follow `ENTROPY0_FAIL_MODE`. The default `sandbox` maps to verdict `proceed`, so an API outage does not fail the job unless `fail-mode` is `deny`.
