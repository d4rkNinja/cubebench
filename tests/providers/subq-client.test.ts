import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_IDS } from "@/engine/cube/cube-moves";
import {
  requestDecision,
  requestMoveScore,
  type RequestDecisionOptions,
  type RequestMoveScoreOptions,
} from "@/providers/subq/subq-client";
import { SubQError } from "@/providers/subq/subq-errors";
import type { DecisionRequest } from "@/types/decision";
import { SUBQ_ENDPOINT, SUBQ_MODEL } from "@/types/subq";

function mockResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "Mock",
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    } as Headers,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function validBody(choice = "RIGHT_CW") {
  return {
    model: SUBQ_MODEL,
    answers: {
      next_move: {
        type: "choice",
        choice,
        probabilities: Object.fromEntries(
          ACTION_IDS.map((id) => [id, 1 / 18]),
        ),
        confidence: 0.42,
      },
    },
    usage: { input_tokens: 900, output_tokens: 0 },
  };
}

const requestBody: DecisionRequest = {
  model: SUBQ_MODEL,
  state: { task: "unit test" },
  questions: {
    next_move: { type: "choice", criteria: { UP_CW: "U" } },
  },
};

function validScoreBody(score = 3) {
  return {
    model: SUBQ_MODEL,
    answers: {
      move_score: {
        type: "score",
        score,
        legend: { "0": "worst", "4": "best" },
        probabilities: { "0": 0, "1": 0.1, "2": 0.2, "3": 0.5, "4": 0.2 },
        confidence: 0.7,
      },
    },
    usage: { input_tokens: 1200, output_tokens: 0 },
  };
}

const scoreRequestBody: DecisionRequest = {
  model: SUBQ_MODEL,
  state: { task: "unit test", proposed_move: { action_id: "RIGHT_CW" } },
  questions: {
    move_score: { type: "score", criteria: ["0: worst", "4: best"] },
  },
};

function options(
  overrides: Partial<RequestDecisionOptions> = {},
): RequestDecisionOptions {
  return {
    apiKey: "sk-header-only",
    signal: new AbortController().signal,
    timeoutMs: 5_000,
    maxRetries: 0,
    requestBody,
    ...overrides,
  };
}

function scoreOptions(
  overrides: Partial<RequestMoveScoreOptions> = {},
): RequestMoveScoreOptions {
  return {
    apiKey: "sk-header-only",
    signal: new AbortController().signal,
    timeoutMs: 5_000,
    maxRetries: 0,
    requestBody: scoreRequestBody,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("requestDecision", () => {
  it("sends the key only as a header and returns the exact validated choice", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, validBody()));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestDecision(options());

    expect(result.selectedActionId).toBe("RIGHT_CW");
    expect(result.selectedMove).toBe("R");
    expect(result.selectedProbability).toBeCloseTo(1 / 18);
    expect(result.transmittedRequest).toBe(JSON.stringify(requestBody));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SUBQ_ENDPOINT);
    expect(init.headers).toMatchObject({
      Authorization: "Bearer sk-header-only",
      "Content-Type": "application/json",
    });
    expect(String(init.body)).not.toContain("sk-header-only");
  });

  it("rejects a choice outside the 18 identifiers without a fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(mockResponse(200, validBody("UP"))),
    );

    await expect(requestDecision(options())).rejects.toMatchObject({
      kind: "invalid_choice",
    });
  });

  it("rejects probability keys that are not exactly the 18 actions", async () => {
    const body = validBody();
    delete (body.answers.next_move.probabilities as Record<string, number>)
      .UP_CW;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(200, body)));

    await expect(requestDecision(options())).rejects.toMatchObject({
      kind: "invalid_response",
    });
  });

  it("maps 401 to an auth error and does not retry it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(mockResponse(401, { detail: "invalid key" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      requestDecision(options({ maxRetries: 2 })),
    ).rejects.toMatchObject({ kind: "auth" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a 429 with the server's retry-after and then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        mockResponse(429, { detail: "slow down" }, { "retry-after": "0" }),
      )
      .mockResolvedValueOnce(mockResponse(200, validBody("UP_180")));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestDecision(options({ maxRetries: 1 }));
    expect(result.selectedActionId).toBe("UP_180");
    expect(result.httpAttempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports a network failure honestly, including the CORS possibility", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    const error = await requestDecision(options()).catch(
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(SubQError);
    expect((error as SubQError).kind).toBe("network");
    expect((error as SubQError).message).toContain("CORS");
  });
});

describe("requestMoveScore", () => {
  it("returns the validated score, legend and probabilities", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(mockResponse(200, validScoreBody()));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestMoveScore(scoreOptions());

    expect(result.model).toBe(SUBQ_MODEL);
    expect(result.score).toBe(3);
    expect(result.legend).toEqual({ "0": "worst", "4": "best" });
    expect(result.probabilities["4"]).toBeCloseTo(0.2);
    expect(result.confidence).toBe(0.7);
    expect(result.inputTokens).toBe(1200);
    expect(result.transmittedRequest).toBe(JSON.stringify(scoreRequestBody));
    expect(result.httpAttempts).toBe(1);
    expect(result.requestId).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed score answer without a fallback", async () => {
    const body = validScoreBody();
    (body.answers.move_score as { score: unknown }).score = "three";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(200, body)));

    const error = await requestMoveScore(scoreOptions()).catch(
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(SubQError);
    expect((error as SubQError).kind).toBe("invalid_response");
    expect((error as SubQError).detail).toBeTruthy();
  });
});
