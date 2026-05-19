import type { DecisionResult } from "./result.js";

export class Entropy0Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Entropy0Error";
  }
}

export class AuthenticationError extends Entropy0Error {
  constructor(message = "Invalid or missing Entropy0 API key.") {
    super(message);
    this.name = "AuthenticationError";
  }
}

export class RateLimitError extends Entropy0Error {
  constructor(message = "Entropy0 API rate limit exceeded.") {
    super(message);
    this.name = "RateLimitError";
  }
}

export class APIError extends Entropy0Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(`Entropy0 API error ${status}: ${message}`);
    this.name = "APIError";
    this.status = status;
  }
}

export class BlockedByEntropy0Error extends Entropy0Error {
  readonly result: DecisionResult;
  constructor(result: DecisionResult) {
    super(
      `Fetch blocked by Entropy0: action=${result.action} target=${result.targetValue} reason_codes=${result.reasonCodes.join(",")}`
    );
    this.name = "BlockedByEntropy0Error";
    this.result = result;
  }
}
