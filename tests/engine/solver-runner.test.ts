import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemorySessionRepository } from "@/storage/repositories/memory-repository";
import {
  RunnerError,
  isSessionActive,
  pauseSessionRun,
  startSessionRun,
  stepSessionOnce,
  stopSessionRun,
  type DecisionProvider,
  type LlmDecisionProvider,
  type RunnerOptions,
} from "@/engine/runner/solver-runner";
import { createSolverSession } from "@/engine/runner/session-machine";
import { generateFixture, solvedFixture } from "@/engine/benchmark/fixtures";
import {
  ACTIONS,
  requireActionById,
} from "@/engine/cube/cube-moves";
import type {
  SubQDecisionResult,
  SubQResponse,
} from "@/types/decision";
import type { RequestDecisionOptions } from "@/providers/subq/subq-client";
import type { RequestLlmMoveOptions } from "@/providers/subq/subq-llm";
import { SUBQ_LLM_MODEL } from "@/types/subq";
import { SubQError } from "@/providers/subq/subq-errors";
import { DEFAULT_BUDGETS, type SolverSession } from "@/types/session";

const SETTINGS = {
  difficulty: 5,
  budgets: { ...DEFAULT_BUDGETS, maxMoves: 50, maxRequests: 50 },
  requestTimeoutMs: 5_000,
  maxRetries: 1,
};

function resultFor(
  options: RequestDecisionOptions,
  actionId: string,
  attempts = 1,
): SubQDecisionResult {
  const action = requireActionById(actionId);
  const probabilities = Object.fromEntries(
    ACTIONS.map((entry) => [
      entry.id,
      entry.id === actionId ? 0.9 : 0.1 / 17,
    ]),
  );
  const response: SubQResponse = {
    model: "subq-snap-1.3",
    answers: {
      next_move: {
        type: "choice",
        choice: actionId,
        probabilities,
        confidence: 0.8,
      },
    },
    usage: { input_tokens: 1000, output_tokens: 0 },
  };
  return {
    requestId: options.requestId ?? "request",
    response,
    latencyMs: 50,
    transmittedRequest: JSON.stringify(options.requestBody),
    selectedActionId: actionId,
    selectedMove: action.move,
    selectedProbability: probabilities[actionId] ?? null,
    confidence: 0.8,
    httpAttempts: attempts,
    model: response.model,
    probabilities,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    responseJson: JSON.stringify(response),
  };
}

class MockProvider implements DecisionProvider {
  calls: RequestDecisionOptions[] = [];
  handler: (options: RequestDecisionOptions) => Promise<SubQDecisionResult>;
  started: Promise<void>;
  private markStarted!: () => void;

  constructor(
    handler: (options: RequestDecisionOptions) => Promise<SubQDecisionResult>,
  ) {
    this.handler = handler;
    this.started = new Promise((resolve) => {
      this.markStarted = resolve;
    });
  }

  requestDecision(options: RequestDecisionOptions): Promise<SubQDecisionResult> {
    this.calls.push(options);
    options.onAttempt?.(1);
    this.markStarted();
    return this.handler(options);
  }
}

async function createSession(): Promise<{
  repository: MemorySessionRepository;
  session: SolverSession;
}> {
  const repository = new MemorySessionRepository();
  const session = createSolverSession(generateFixture(5, 1234), SETTINGS);
  await repository.createSession(session);
  return { repository, session };
}

function optionsFor(
  repository: MemorySessionRepository,
  client: DecisionProvider,
  clock = () => 1000,
): RunnerOptions {
  return { repository, client, apiKey: "test-key", now: clock };
}

describe("solver runner", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("detects an already solved cube without an API request", async () => {
    const repository = new MemorySessionRepository();
    const session = createSolverSession(solvedFixture(), SETTINGS);
    await repository.createSession(session);
    const client = new MockProvider(async () => {
      throw new Error("The provider must not be called for a solved cube.");
    });
    await startSessionRun(session.id, optionsFor(repository, client));
    const final = await repository.getSession(session.id);
    expect(client.calls).toHaveLength(0);
    expect(final?.status).toBe("SOLVED");
  });

  it("commits one decision and advances the authoritative state", async () => {
    const { repository, session } = await createSession();
    const client = new MockProvider(async (options) =>
      resultFor(options, "RIGHT_CW"),
    );
    await stepSessionOnce(session.id, optionsFor(repository, client));
    const final = await repository.getSession(session.id);
    const decisions = await repository.getDecisions(session.id);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.selectedMove).toBe("R");
    expect(final?.executedMoves).toEqual(["R"]);
    expect(final?.currentFacelets).toBe(decisions[0]!.stateAfter);
    expect(final?.requestCount).toBe(1);
    expect(final?.totalInputTokens).toBe(1000);
    expect(final?.status).toBe("PAUSED");
  });

  it("runs a move returned by the LLM provider", async () => {
    const { repository, session } = await createSession();
    const decisionClient = new MockProvider(async () => {
      throw new Error("The decision provider must not be called in LLM mode.");
    });
    const calls: RequestLlmMoveOptions[] = [];
    const llmClient: LlmDecisionProvider = {
      requestMove: async (options) => {
        calls.push(options);
        options.onAttempt?.(1);
        return {
          requestId: "llm-request",
          model: SUBQ_LLM_MODEL,
          selectedActionId: "RIGHT_CW",
          selectedMove: "R",
          selectedProbability: null,
          confidence: null,
          probabilities: null,
          inputTokens: 1200,
          outputTokens: 40,
          latencyMs: 30,
          transmittedRequest: JSON.stringify({ model: SUBQ_LLM_MODEL }),
          responseJson: JSON.stringify({ output: [] }),
          httpAttempts: 1,
        };
      },
    };

    await stepSessionOnce(session.id, {
      ...optionsFor(repository, decisionClient),
      provider: "llm",
      llmClient,
    });

    const final = await repository.getSession(session.id);
    const decisions = await repository.getDecisions(session.id);
    expect(decisionClient.calls).toHaveLength(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.input).toContain("UP_CW");
    expect(calls[0]?.input).not.toContain(
      JSON.stringify(session.fixture.scramble),
    );
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.selectedMove).toBe("R");
    expect(decisions[0]?.model).toBe(SUBQ_LLM_MODEL);
    expect(decisions[0]?.probabilities).toBeNull();
    expect(final?.executedMoves).toEqual(["R"]);
    expect(final?.totalInputTokens).toBe(1200);
    expect(final?.totalOutputTokens).toBe(40);
    expect(final?.status).toBe("PAUSED");
  });

  it("commits every move from a multi-move move_cube result, in order", async () => {
    const { repository, session } = await createSession();
    const llmClient: LlmDecisionProvider = {
      requestMove: async () => ({
        requestId: "llm-multi",
        model: SUBQ_LLM_MODEL,
        selectedActionId: "RIGHT_CW",
        selectedMove: "R",
        moves: ["R", "U", "R'"],
        progressPercent: 50,
        selectedProbability: null,
        confidence: null,
        probabilities: null,
        inputTokens: 900,
        outputTokens: 30,
        latencyMs: 25,
        transmittedRequest: JSON.stringify({ model: SUBQ_LLM_MODEL }),
        responseJson: JSON.stringify({ output: [] }),
        httpAttempts: 1,
      }),
    };

    await stepSessionOnce(session.id, {
      ...optionsFor(repository, new MockProvider(async () => {
        throw new Error("unused");
      })),
      provider: "llm",
      llmClient,
    });

    const final = await repository.getSession(session.id);
    const decisions = await repository.getDecisions(session.id);
    expect(decisions).toHaveLength(3);
    expect(decisions.map((d) => d.selectedMove)).toEqual(["R", "U", "R'"]);
    expect(decisions.map((d) => d.selectedActionId)).toEqual([
      "RIGHT_CW",
      "UP_CW",
      "RIGHT_CCW",
    ]);
    expect(decisions[0]?.stateAfter).toBe(decisions[1]?.stateBefore);
    expect(decisions[1]?.stateAfter).toBe(decisions[2]?.stateBefore);
    expect(final?.currentFacelets).toBe(decisions[2]?.stateAfter);
    expect(final?.executedMoves).toEqual(["R", "U", "R'"]);
    expect(final?.totalInputTokens).toBe(900);
    expect(final?.status).toBe("PAUSED");
  });

  it("marks the session ERROR when the LLM returns no legal move", async () => {
    const { repository, session } = await createSession();
    const llmClient: LlmDecisionProvider = {
      requestMove: async () => {
        throw new SubQError({
          kind: "invalid_choice",
          message: "The LLM did not return exactly one legal action identifier.",
        });
      },
    };
    await stepSessionOnce(session.id, {
      ...optionsFor(
        repository,
        new MockProvider(async () => {
          throw new Error("unused");
        }),
      ),
      provider: "llm",
      llmClient,
    });
    const final = await repository.getSession(session.id);
    expect(final?.status).toBe("ERROR");
    expect(await repository.getDecisions(session.id)).toHaveLength(0);
  });

  it("builds each request from the latest committed state", async () => {
    const { repository, session } = await createSession();
    const actionIds = ["RIGHT_CW", "UP_CW", "FRONT_CCW"] as const;
    let index = 0;
    const client = new MockProvider(async (options) => {
      const actionId = actionIds[index] ?? "RIGHT_CW";
      index += 1;
      return resultFor(options, actionId);
    });
    for (let step = 0; step < actionIds.length; step += 1) {
      await stepSessionOnce(session.id, optionsFor(repository, client));
    }
    const final = await repository.getSession(session.id);
    const decisions = await repository.getDecisions(session.id);
    expect(client.calls).toHaveLength(3);
    expect(decisions).toHaveLength(3);
    expect(
      (client.calls[1]!.requestBody.state as {
        current_configuration: { facelets: string };
      }).current_configuration.facelets,
    ).toBe(decisions[0]!.stateAfter);
    expect(
      (client.calls[2]!.requestBody.state as {
        current_configuration: { facelets: string };
      }).current_configuration.facelets,
    ).toBe(decisions[1]!.stateAfter);
    expect(final?.executedMoves).toEqual(["R", "U", "F'"]);
  });

  it("steps once and pauses", async () => {
    const { repository, session } = await createSession();
    const client = new MockProvider(async (options) =>
      resultFor(options, "UP_CW"),
    );
    await stepSessionOnce(session.id, optionsFor(repository, client));
    const final = await repository.getSession(session.id);
    expect(final?.status).toBe("PAUSED");
    expect(final?.executedMoves).toHaveLength(1);
  });

  it("pauses after an in-flight decision commits", async () => {
    const { repository, session } = await createSession();
    const client = new MockProvider(async (options) => {
      pauseSessionRun(session.id);
      return resultFor(options, "RIGHT_CW");
    });
    await startSessionRun(session.id, optionsFor(repository, client));
    const final = await repository.getSession(session.id);
    expect(final?.status).toBe("PAUSED");
    expect(final?.executedMoves).toEqual(["R"]);
  });

  it("stops at the move budget and reports the reason", async () => {
    const repository = new MemorySessionRepository();
    const session = createSolverSession(generateFixture(5, 99), {
      ...SETTINGS,
      budgets: { ...SETTINGS.budgets, maxMoves: 1 },
    });
    await repository.createSession(session);
    const client = new MockProvider(async (options) =>
      resultFor(options, "RIGHT_CW"),
    );
    await startSessionRun(session.id, optionsFor(repository, client));
    const final = await repository.getSession(session.id);
    expect(final?.status).toBe("UNSOLVED");
    expect(final?.terminationReason).toBe("MOVE_LIMIT");
    expect(final?.executedMoves).toHaveLength(1);
  });

  it("marks the session ERROR when SubQ returns an invalid choice", async () => {
    const { repository, session } = await createSession();
    const client = new MockProvider(async () => {
      throw new SubQError({
        kind: "invalid_choice",
        message: "Invalid AI-selected action",
      });
    });
    await startSessionRun(session.id, optionsFor(repository, client));
    const final = await repository.getSession(session.id);
    expect(final?.status).toBe("ERROR");
    expect(final?.terminationReason).toBe("PROVIDER_ERROR");
    expect(await repository.getDecisions(session.id)).toHaveLength(0);
  });

  it("never commits a cancelled request", async () => {
    const { repository, session } = await createSession();
    const client = new MockProvider(
      (options) =>
        new Promise<SubQDecisionResult>((_resolve, reject) => {
          options.signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    const options = optionsFor(repository, client);
    const run = startSessionRun(session.id, options);
    await client.started;
    await stopSessionRun(session.id, options);
    await run;
    const final = await repository.getSession(session.id);
    expect(final?.status).toBe("CANCELLED");
    expect(await repository.getDecisions(session.id)).toHaveLength(0);
    expect(isSessionActive(session.id)).toBe(false);
  });

  it("discards a response from an older session revision", async () => {
    const { repository, session } = await createSession();
    let resolveResult: ((result: SubQDecisionResult) => void) | null = null;
    const client = new MockProvider(
      (options) =>
        new Promise<SubQDecisionResult>((resolve) => {
          resolveResult = (result) => resolve(result);
          void options;
        }),
    );
    const run = startSessionRun(session.id, optionsFor(repository, client));
    await client.started;
    const latest = await repository.getSession(session.id);
    await repository.updateSession(
      { ...latest!, status: "PAUSED" },
      latest!.revision,
    );
    resolveResult!(resultFor(client.calls[0]!, "RIGHT_CW"));
    await run;
    expect(await repository.getDecisions(session.id)).toHaveLength(0);
    const final = await repository.getSession(session.id);
    expect(final?.executedMoves).toHaveLength(0);
    expect(final?.status).toBe("PAUSED");
  });

  it("allows only one active inference per session", async () => {
    const { repository, session } = await createSession();
    const client = new MockProvider(
      (options) => new Promise((resolve) => setTimeout(() => resolve(resultFor(options, "RIGHT_CW")), 20)),
    );
    const options = optionsFor(repository, client);
    const run = startSessionRun(session.id, options);
    await client.started;
    expect(() => startSessionRun(session.id, options)).toThrow(RunnerError);
    await stopSessionRun(session.id, options);
    await run;
    expect(isSessionActive(session.id)).toBe(false);
  });
});
