# Entropy0 + Vercel AI SDK

`LanguageModelV1Middleware` that intercepts URL-bearing tool calls and evaluates them through Entropy0 before the underlying model sees the tool result.

## How it works

```
model generates tool_call: fetch_url({ url: "..." })
  → middleware intercepts
  → calls entropy0 /v1/decide
  → proceed / proceed_with_caution → tool call passes through
  → sandbox / escalate / deny      → args flagged with _entropy0_blocked
                                     → model surfaces block to user
```

The middleware intercepts after `doGenerate` returns tool calls but before they are forwarded to your tool executor. It recognises common URL tool names (`fetch_url`, `browse`, `navigate`, `get_url`, `http_get`) and any tool argument named `url`, `href`, `link`, `target`, or `uri`.

## Setup

```bash
npm install ai @ai-sdk/openai
export ENTROPY0_API_KEY=sk_ent0_xxxx
export OPENAI_API_KEY=sk-...
npx tsx example.ts
```

## Options

| Option | Default | Description |
|---|---|---|
| `apiKey` | required | Entropy0 API key |
| `policy` | `balanced` | Risk tolerance: open / balanced / strict / critical |
| `interactionKind` | `fetch` | How the agent is interacting with the source |
| `sensitivity` | `medium` | Data sensitivity context |
| `blockActions` | `[sandbox, escalate_to_human, deny]` | Which actions block the tool call |
| `onBlock` | — | Callback called when a URL is blocked |
| `baseUrl` | `https://entropy0.ai/api` | Override for staging |
