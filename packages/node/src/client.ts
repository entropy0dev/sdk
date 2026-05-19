import type { ClientOptions, DecideOptions, RawDecisionResponse } from "./types.js";
import { DecisionResult } from "./result.js";
import { APIError, AuthenticationError, RateLimitError } from "./errors.js";

export class Entropy0Client {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly defaultPolicy: string;
  private readonly timeoutMs: number;

  constructor(options: ClientOptions = {}) {
    const key = options.apiKey ?? process.env["ENTROPY0_API_KEY"] ?? "";
    if (!key) {
      throw new AuthenticationError(
        "No API key provided. Pass apiKey or set ENTROPY0_API_KEY."
      );
    }
    this.apiKey        = key;
    this.baseUrl       = (options.baseUrl ?? process.env["ENTROPY0_API_URL"] ?? "https://entropy0.ai/api").replace(/\/$/, "");
    this.defaultPolicy = options.defaultPolicy ?? "balanced";
    this.timeoutMs     = options.timeoutMs ?? 10_000;
  }

  /** Evaluate a URL or domain against Entropy0 trust signals.
   *
   * @param target  A full URL ("https://example.com/path") or bare domain ("example.com").
   * @param options Override policy profile or target type for this call.
   *
   * @example
   * const result = await client.decide("https://github.com");
   * if (result.shouldFetch) {
   *   // safe to retrieve content
   * }
   */
  async decide(target: string, options: DecideOptions = {}): Promise<DecisionResult> {
    const targetType = options.targetType ?? (target.startsWith("http") ? "url" : "domain");
    const policy     = options.policyProfile ?? this.defaultPolicy;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/v1/decide`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": this.apiKey,
        },
        body: JSON.stringify({
          target: { type: targetType, value: target },
          interaction: { kind: "fetch", mode: "read_only", sensitivity: "medium" },
          policy: { profile: policy },
        }),
        signal: controller.signal,
      });

      const text = await res.text();

      if (res.status === 401 || res.status === 403) throw new AuthenticationError();
      if (res.status === 429) throw new RateLimitError();
      if (!res.ok) throw new APIError(res.status, text);

      return new DecisionResult(JSON.parse(text) as RawDecisionResponse);
    } catch (err) {
      if (err instanceof Entropy0Error) throw err;
      // AbortError from timeout
      if (err instanceof Error && err.name === "AbortError") {
        throw new APIError(0, `Request timed out after ${this.timeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

// Needed for the catch clause check above — import avoids circular dep issue
import { Entropy0Error } from "./errors.js";
