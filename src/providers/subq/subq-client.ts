import { ACTION_IDS, getActionById } from "@/engine/cube/cube-moves";
import { sleep, withTimeout } from "@/lib/async";
import { newId } from "@/lib/ids";
import type { DecisionRequest, SubQDecisionResult } from "@/types/decision";
import {
  SUBQ_ENDPOINT,
  SUBQ_MODEL,
  type SubQRequestOptions,
} from "@/types/subq";
import { SubQError, parseRetryAfterMs } from "./subq-errors";
import {
  anyAnswerResponseSchema,
  moveScoreResponseSchema,
  snapResponseSchema,
} from "./subq-schema";

export interface RequestDecisionOptions extends SubQRequestOptions {
  requestBody: DecisionRequest;
  requestId?: string;
}

export interface RequestMoveScoreOptions extends SubQRequestOptions {
  requestBody: DecisionRequest;
  requestId?: string;
}

export interface SubQScoreResult {
  requestId: string;
  model: string;
  score: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
  inputTokens: number;
  latencyMs: number;
  transmittedRequest: string;
  httpAttempts: number;
}

interface RawSubQResponse {
  raw: unknown;
  latencyMs: number;
  attempts: number;
  transmitted: string;
}

function backoffMs(attempt: number, retryAfterMs: number | null): number {
  if (retryAfterMs !== null) return retryAfterMs;
  const base = Math.min(8000, 500 * 2 ** (attempt - 1));
  return base + Math.floor(Math.random() * 250);
}

async function errorFromResponse(response: Response): Promise<SubQError> {
  let message = `${response.status} ${response.statusText}`.trim();
  let errorType: string | null = null;
  try {
    const text = await response.text();
    if (text) {
      try {
        const parsed = JSON.parse(text) as {
          detail?: unknown;
          error?: { message?: string; type?: string };
        };
        if (typeof parsed.detail === "string") {
          message = parsed.detail;
        } else if (parsed.detail && typeof parsed.detail === "object") {
          const detail = parsed.detail as { message?: string; error_type?: string };
          if (detail.message) message = detail.message;
          if (detail.error_type) errorType = detail.error_type;
        } else if (parsed.error?.message) {
          message = parsed.error.message;
        }
      } catch {
        message = text.slice(0, 500);
      }
    }
  } catch {
    // Keep the status line as the message.
  }

  const status = response.status;
  const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
  const contextLike =
    status === 400 && /token|context|too long|maximum/i.test(message);

  if (status === 401) {
    return new SubQError({
      kind: "auth",
      status,
      message: `SubQ authentication failed (401): ${message}`,
      detail: errorType,
    });
  }
  if (status === 402) {
    return new SubQError({
      kind: "credits",
      status,
      message: `SubQ reports insufficient credits (402): ${message}`,
      detail: errorType,
    });
  }
  if (status === 403) {
    return new SubQError({
      kind: "permission",
      status,
      message: `This API key cannot use the requested model (403): ${message}`,
      detail: errorType,
    });
  }
  if (status === 429) {
    return new SubQError({
      kind: "rate_limit",
      status,
      message: `SubQ rate limit reached (429). Retrying with backoff: ${message}`,
      retryable: true,
      retryAfterMs,
      detail: errorType,
    });
  }
  if (status === 503 || status === 529) {
    return new SubQError({
      kind: "overloaded",
      status,
      message: `SubQ is temporarily unavailable (${status}): ${message}`,
      retryable: true,
      retryAfterMs,
      detail: errorType,
    });
  }
  if (status >= 500) {
    return new SubQError({
      kind: "server",
      status,
      message: `SubQ server error (${status}): ${message}`,
      retryable: true,
      retryAfterMs,
      detail: errorType,
    });
  }
  if (contextLike) {
    return new SubQError({
      kind: "context",
      status,
      message: `The decision request exceeded the model context limit (400): ${message}`,
      detail: errorType,
    });
  }
  if (status === 422 || status === 400) {
    return new SubQError({
      kind: "validation",
      status,
      message: `SubQ rejected the request (${status}): ${message}`,
      detail: errorType,
    });
  }
  return new SubQError({
    kind: "unknown",
    status,
    message: `SubQ request failed (${status}): ${message}`,
    detail: errorType,
  });
}

async function postSubQ(
  body: unknown,
  options: SubQRequestOptions,
): Promise<RawSubQResponse> {
  const { apiKey, signal, timeoutMs, maxRetries, onAttempt } = options;
  const transmitted = JSON.stringify(body);
  const attempts = Math.max(1, maxRetries + 1);

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (signal.aborted) {
      throw new SubQError({
        kind: "aborted",
        message: "The SubQ request was cancelled.",
      });
    }
    onAttempt?.(attempt);
    const timeout = withTimeout(signal, timeoutMs);
    const startedAt = performance.now();
    try {
      const response = await fetch(SUBQ_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: transmitted,
        signal: timeout.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        const error = await errorFromResponse(response);
        if (error.retryable && attempt < attempts) {
          await sleep(backoffMs(attempt, error.retryAfterMs), signal);
          continue;
        }
        throw error;
      }

      const raw: unknown = await response.json();
      const latencyMs = performance.now() - startedAt;
      return { raw, latencyMs, attempts: attempt, transmitted };
    } catch (error) {
      if (error instanceof SubQError) {
        if (error.kind === "aborted") throw error;
        if (error.retryable && attempt < attempts) {
          await sleep(backoffMs(attempt, error.retryAfterMs), signal);
          continue;
        }
        throw error;
      }
      if (signal.aborted) {
        throw new SubQError({
          kind: "aborted",
          message: "The SubQ request was cancelled.",
          cause: error,
        });
      }
      if (timeout.didTimeOut()) {
        const timeoutError = new SubQError({
          kind: "timeout",
          message: `SubQ did not respond within ${Math.round(timeoutMs / 1000)} seconds.`,
          retryable: attempt < attempts,
          cause: error,
        });
        if (attempt < attempts) {
          await sleep(backoffMs(attempt, null), signal);
          continue;
        }
        throw timeoutError;
      }
      const networkError = new SubQError({
        kind: "network",
        message:
          "The network request to SubQ failed. This can also happen when the API does not allow browser requests from this origin (CORS).",
        retryable: attempt < attempts,
        cause: error,
      });
      if (attempt < attempts) {
        await sleep(backoffMs(attempt, null), signal);
        continue;
      }
      throw networkError;
    } finally {
      timeout.cleanup();
    }
  }

  throw new SubQError({
    kind: "unknown",
    message: "The SubQ request failed after all attempts.",
  });
}

/**
 * Ask SubQ Snap for one solving decision. The returned choice is validated
 * against the exact 18 action identifiers; there is no fallback move.
 */
export async function requestDecision(
  options: RequestDecisionOptions,
): Promise<SubQDecisionResult> {
  const requestId = options.requestId ?? newId();
  const result = await postSubQ(options.requestBody, options);

  const parsed = snapResponseSchema.safeParse(result.raw);
  if (!parsed.success) {
    throw new SubQError({
      kind: "invalid_response",
      message:
        "SubQ returned a response that does not match the documented choice schema.",
      detail: parsed.error.message,
    });
  }

  const answer = parsed.data.answers.next_move;
  const action = getActionById(answer.choice);
  if (!action) {
    throw new SubQError({
      kind: "invalid_choice",
      message: `SubQ selected an action outside the available action set: ${answer.choice}`,
    });
  }

  const probabilityKeys = Object.keys(answer.probabilities).sort();
  const expectedKeys = [...ACTION_IDS].sort();
  if (
    probabilityKeys.length !== expectedKeys.length ||
    probabilityKeys.some((key, index) => key !== expectedKeys[index])
  ) {
    throw new SubQError({
      kind: "invalid_response",
      message:
        "SubQ probability keys do not match the 18 available action identifiers.",
    });
  }

  return {
    requestId,
    response: parsed.data,
    latencyMs: result.latencyMs,
    transmittedRequest: result.transmitted,
    selectedActionId: answer.choice,
    selectedMove: action.move,
    selectedProbability: answer.probabilities[answer.choice] ?? null,
    confidence: answer.confidence,
    httpAttempts: result.attempts,
    model: parsed.data.model,
    probabilities: answer.probabilities,
    inputTokens: parsed.data.usage.input_tokens,
    outputTokens: parsed.data.usage.output_tokens,
    responseJson: JSON.stringify(parsed.data),
  };
}

/**
 * Ask SubQ Snap to score one proposed move. The answer is validated against
 * the documented score schema; there is no fallback score.
 */
export async function requestMoveScore(
  options: RequestMoveScoreOptions,
): Promise<SubQScoreResult> {
  const requestId = options.requestId ?? newId();
  const result = await postSubQ(options.requestBody, options);

  const parsed = moveScoreResponseSchema.safeParse(result.raw);
  if (!parsed.success) {
    throw new SubQError({
      kind: "invalid_response",
      message:
        "SubQ returned a response that does not match the documented move score schema.",
      detail: parsed.error.message,
    });
  }

  const answer = parsed.data.answers.move_score;
  return {
    requestId,
    model: parsed.data.model,
    score: answer.score,
    legend: answer.legend ?? {},
    probabilities: answer.probabilities,
    confidence: answer.confidence,
    inputTokens: parsed.data.usage.input_tokens,
    latencyMs: result.latencyMs,
    transmittedRequest: result.transmitted,
    httpAttempts: result.attempts,
  };
}

export interface ConnectionTestResult {
  model: string;
  latencyMs: number;
  choice: string;
  inputTokens: number;
}

/**
 * Minimal real Decisions API call used by the API key dialog. It verifies the
 * key, the endpoint and the browser's ability to reach SubQ.
 */
export async function testSubQConnection(
  apiKey: string,
  signal: AbortSignal,
  timeoutMs = 20_000,
): Promise<ConnectionTestResult> {
  const body = {
    model: SUBQ_MODEL,
    state: {
      task: "CubeBench connection test",
      note: "A minimal decision request used to verify API credentials and connectivity. No cube state is involved.",
    },
    questions: {
      connection: {
        type: "choice",
        instructions: "Is this connection test request valid?",
        criteria: {
          ok: "The request is valid and the API is reachable",
          fail: "The request is not valid",
        },
      },
    },
  };

  const result = await postSubQ(body, {
    apiKey,
    signal,
    timeoutMs,
    maxRetries: 1,
  });
  const parsed = anyAnswerResponseSchema.safeParse(result.raw);
  if (!parsed.success) {
    throw new SubQError({
      kind: "invalid_response",
      message: "SubQ responded, but not with a documented choice answer.",
      detail: parsed.error.message,
    });
  }
  const answer = parsed.data.answers.connection;
  if (!answer) {
    throw new SubQError({
      kind: "invalid_response",
      message: "SubQ responded without an answer to the connection question.",
    });
  }
  return {
    model: parsed.data.model,
    latencyMs: result.latencyMs,
    choice: answer.choice,
    inputTokens: parsed.data.usage.input_tokens,
  };
}
