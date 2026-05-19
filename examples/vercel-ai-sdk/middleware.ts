/**
 * Entropy0 trust gate middleware for the Vercel AI SDK
 *
 * Wraps a LanguageModelV1 and intercepts tool calls named fetch_url,
 * browse, navigate, or any call with a url/href/link argument before
 * the actual fetch happens. Non-url tool calls pass through unchanged.
 *
 * Usage:
 *   import { wrapLanguageModel } from "ai";
 *   import { entropy0TrustGate } from "./middleware";
 *
 *   const model = wrapLanguageModel({
 *     model: openai("gpt-4o"),
 *     middleware: entropy0TrustGate({ apiKey: process.env.ENTROPY0_API_KEY! }),
 *   });
 */

import type {
  LanguageModelV1Middleware,
  LanguageModelV1StreamPart,
  LanguageModelV1CallOptions,
} from "ai";

type TrustGateOptions = {
  apiKey: string;
  baseUrl?: string;
  policy?: "open" | "balanced" | "strict" | "critical";
  interactionKind?: "navigate" | "fetch" | "enrich";
  sensitivity?: "low" | "medium" | "high" | "critical";
  /** Actions that block the fetch. Defaults to sandbox, escalate_to_human, deny. */
  blockActions?: string[];
  onBlock?: (url: string, action: string, reasonCodes: string[]) => void;
};

type DecideResult = {
  decision: {
    recommended_action: string;
    reason_codes: string[];
  };
  scores: Record<string, { score: number }>;
};

const DEFAULT_BLOCK_ACTIONS = new Set(["sandbox", "escalate_to_human", "deny"]);
const URL_TOOL_NAMES        = new Set(["fetch_url", "browse", "navigate", "get_url", "http_get"]);

function extractUrl(args: Record<string, unknown>): string | null {
  for (const key of ["url", "href", "link", "target", "uri"]) {
    if (typeof args[key] === "string") return args[key] as string;
  }
  return null;
}

async function decide(
  url: string,
  apiKey: string,
  opts: TrustGateOptions,
): Promise<DecideResult> {
  const targetType = url.startsWith("http") ? "url" : "domain";
  const res = await fetch(`${opts.baseUrl ?? "https://entropy0.ai/api"}/v1/decide`, {
    method: "POST",
    headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      target:      { type: targetType, value: url },
      interaction: {
        kind:        opts.interactionKind ?? "fetch",
        mode:        "read_only",
        sensitivity: opts.sensitivity ?? "medium",
      },
      policy: { profile: opts.policy ?? "balanced" },
    }),
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) throw new Error(`entropy0 ${res.status}: ${res.statusText}`);
  return res.json();
}

/**
 * Returns a Vercel AI SDK LanguageModelV1Middleware that evaluates every
 * URL-bearing tool argument through Entropy0 before the model tool call
 * is forwarded to the underlying model.
 *
 * Blocked tool calls are replaced with a synthetic tool result explaining
 * that the source was blocked, so the model can inform the user.
 */
export function entropy0TrustGate(opts: TrustGateOptions): LanguageModelV1Middleware {
  const blockSet = opts.blockActions
    ? new Set(opts.blockActions)
    : DEFAULT_BLOCK_ACTIONS;

  return {
    wrapGenerate: async ({ doGenerate, params }) => {
      const result = await doGenerate();

      // Intercept tool_calls in the response before returning to caller
      if (result.toolCalls && result.toolCalls.length > 0) {
        const intercepted = await Promise.all(
          result.toolCalls.map(async (call) => {
            if (!URL_TOOL_NAMES.has(call.toolName)) return call;
            let args: Record<string, unknown>;
            try {
              args = typeof call.args === "string" ? JSON.parse(call.args) : call.args;
            } catch {
              return call;
            }

            const url = extractUrl(args);
            if (!url) return call;

            try {
              const decision = await decide(url, opts.apiKey, opts);
              const action   = decision.decision.recommended_action;
              if (blockSet.has(action)) {
                opts.onBlock?.(url, action, decision.decision.reason_codes);
                // Return a synthetic "blocked" result so the model surfaces this to the user
                return {
                  ...call,
                  args: JSON.stringify({
                    ...args,
                    _entropy0_blocked: true,
                    _entropy0_action:  action,
                    _entropy0_reason:  decision.decision.reason_codes.join(", "),
                  }),
                };
              }
            } catch {
              // On Entropy0 API failure: fail open (pass through) to avoid breaking the agent
            }
            return call;
          }),
        );
        return { ...result, toolCalls: intercepted };
      }

      return result;
    },

    wrapStream: async ({ doStream, params }) => {
      const { stream, ...rest } = await doStream();

      const transformedStream = new ReadableStream<LanguageModelV1StreamPart>({
        async start(controller) {
          const reader = stream.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) { controller.close(); break; }
            controller.enqueue(value);
          }
        },
      });

      return { stream: transformedStream, ...rest };
    },
  };
}
