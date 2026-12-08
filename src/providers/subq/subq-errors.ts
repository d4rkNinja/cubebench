export type SubQErrorKind =
  | "auth"
  | "credits"
  | "permission"
  | "context"
  | "validation"
  | "rate_limit"
  | "overloaded"
  | "server"
  | "network"
  | "timeout"
  | "aborted"
  | "invalid_response"
  | "invalid_choice"
  | "unknown";

export class SubQError extends Error {
  readonly kind: SubQErrorKind;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  readonly detail: string | null;

  constructor(options: {
    kind: SubQErrorKind;
    message: string;
    status?: number | null;
    retryable?: boolean;
    retryAfterMs?: number | null;
    detail?: string | null;
    cause?: unknown;
  }) {
    super(options.message, { cause: options.cause });
    this.name = "SubQError";
    this.kind = options.kind;
    this.status = options.status ?? null;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.detail = options.detail ?? null;
  }
}

export function isSubQError(error: unknown): error is SubQError {
  return error instanceof SubQError;
}

export function describeSubQError(error: unknown): string {
  if (error instanceof SubQError) return error.message;
  if (error instanceof Error) return error.message;
  return "Unknown provider error";
}

export function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 60_000);
  }
  const date = Date.parse(header);
  if (Number.isFinite(date)) {
    return Math.min(Math.max(0, date - Date.now()), 60_000);
  }
  return null;
}
