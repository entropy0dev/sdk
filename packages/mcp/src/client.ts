import type {
  DecideResponse,
  InteractionKind,
  InteractionMode,
  InteractionSensitivity,
  McpDecideParams,
  McpDecideResponse,
  McpDecideResult,
  PolicyProfile,
  RecommendedAction,
} from "./types";
import { isRecommendedAction, verdictFromAction } from "./verdict";

export type FailMode = "sandbox" | "deny" | "proceed";

export type DecideParams = {
  targetType:             "domain" | "url";
  targetValue:            string;
  interactionKind:        InteractionKind;
  interactionMode:        InteractionMode;
  interactionSensitivity: InteractionSensitivity;
  policyProfile:          PolicyProfile;
  includeEvidence?:       boolean;
};

export type DecideResult =
  | { ok: true;  response: DecideResponse }
  | { ok: false; action: RecommendedAction; errorMessage: string };

export function resolveFailMode(): FailMode {
  const raw = (process.env.ENTROPY0_FAIL_MODE ?? "sandbox").toLowerCase();
  if (raw === "deny" || raw === "proceed") return raw;
  return "sandbox";
}

const URL_PATTERN   = /https?:\/\/[^\s"']+/gi;
const SECRET_PATTERN = /(?:sk_ent0_[A-Za-z0-9_-]+|(?:[Aa][Pp][Ii][-_]?[Kk]ey|[Tt]oken|[Bb]earer|[Ss]ecret)[^\s"',;]*)/g;

function sanitizeError(err: unknown): string {
  if (err instanceof Error && err.name === "AbortError") return "request timed out";
  const raw = err instanceof Error ? err.message : String(err);
  // Strip URLs and anything that looks like a credential token
  const cleaned = raw
    .replace(URL_PATTERN, "[url]")
    .replace(SECRET_PATTERN, "[redacted]");
  // Cap length so stack trace remnants can't sneak through as a very long message
  return cleaned.length > 200 ? cleaned.slice(0, 200) + "…" : cleaned;
}

export function createClient(apiKey: string, baseUrl = "https://entropy0.ai/api") {
  const failMode = resolveFailMode();

  async function decide(params: DecideParams): Promise<DecideResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);

    try {
      const res = await fetch(`${baseUrl}/v1/decide`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": apiKey,
        },
        body: JSON.stringify({
          target: { type: params.targetType, value: params.targetValue },
          interaction: {
            kind:        params.interactionKind,
            mode:        params.interactionMode,
            sensitivity: params.interactionSensitivity,
          },
          policy:  { profile: params.policyProfile },
          options: { include_evidence: params.includeEvidence ?? true },
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const body   = await res.json().catch(() => ({ error: { message: res.statusText } }));
        const rawMsg = (body as any)?.error?.message ?? res.statusText;
        const msg    = sanitizeError(new Error(String(rawMsg)));
        return { ok: false, action: failMode, errorMessage: `API error ${res.status}: ${msg}` };
      }

      const response = await res.json() as DecideResponse;
      return { ok: true, response };

    } catch (err) {
      return { ok: false, action: failMode, errorMessage: sanitizeError(err) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function decideMcp(params: McpDecideParams): Promise<McpDecideResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);

    try {
      const res = await fetch(`${baseUrl}/v1/mcp/decide`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": apiKey,
        },
        body: JSON.stringify({
          url: params.url,
          name: params.name,
          package: params.package,
          repository: params.repository,
          policy: params.policyProfile ? { profile: params.policyProfile } : undefined,
          tools: params.tools,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const body   = await res.json().catch(() => ({ error: { message: res.statusText } }));
        const rawMsg = (body as { error?: { message?: string } })?.error?.message ?? res.statusText;
        const msg    = sanitizeError(new Error(String(rawMsg)));
        return {
          ok: false,
          action: failMode,
          verdict: verdictFromAction(failMode),
          errorMessage: `API error ${res.status}: ${msg}`,
        };
      }

      const response = await res.json() as McpDecideResponse;
      if (!isRecommendedAction(response?.decision?.recommended_action)) {
        return {
          ok: false,
          action: failMode,
          verdict: verdictFromAction(failMode),
          errorMessage: "API response missing decision",
        };
      }
      return { ok: true, response };

    } catch (err) {
      return {
        ok: false,
        action: failMode,
        verdict: verdictFromAction(failMode),
        errorMessage: sanitizeError(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { decide, decideMcp, failMode };
}

export type Entropy0Client = ReturnType<typeof createClient>;
