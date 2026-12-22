import { afterEach, describe, expect, it, vi } from "vitest";
import { RunContext, type Agent, type AgentInputItem } from "@openai/agents";
import type { CubeEnvironment } from "@/engine/decision/cube-environment-tools";
import {
  defaultCreateClientForTest,
  PROMPT_CACHE_KEY,
  readPreviousResponseId,
  readPreviousToolCall,
  requestLlmMove,
  requestSubqResponsesMoveForTest,
  type AgentRunLike,
  type AgentRunnerLike,
  type RequestLlmMoveOptions,
  type SubqResponsesTurnFn,
} from "@/providers/subq/subq-llm";
import { SubQError } from "@/providers/subq/subq-errors";
import { META_LLM_BASE_URL, META_LLM_MODEL, SUBQ_LLM_MODEL } from "@/types/subq";

const MOVE_CUBE_OK = {
  ok: true as const,
  appliedMoves: ["U"] as string[],
  resultingState: "AFTER_U_STATE",
  progressPercent: 66,
  solved: false,
};

function stubEnvironment(
  overrides: Partial<CubeEnvironment> = {},
): CubeEnvironment {
  return {
    getCurrentState: () => "SOLVED_STATE",
    getActionIds: () => ["UP_CW", "UP_CCW"],
    inspectPiece: (position: string) => ({
      found: false,
      error: `No piece at ${position}`,
    }),
    simulateMove: () => ({
      ok: true as const,
      resultingState: "SIMULATED_STATE",
      matchPercent: 55,
      deltaPercent: 5,
      solved: false,
    }),
    simulateMoves: () => ({ ok: false, error: "not simulated" }),
    moveCube: (moves: string[]) => ({ ...MOVE_CUBE_OK, appliedMoves: moves }),
    getHistory: () => [],
    ...overrides,
  } as CubeEnvironment;
}

function usage(
  inputTokens = 100,
  outputTokens = 10,
  cachedInputTokens = 0,
) {
  return { inputTokens, outputTokens, requests: 1, cachedInputTokens };
}

function runResult(overrides: Partial<AgentRunLike> = {}): AgentRunLike {
  return { toolCalls: [], usage: usage(), ...overrides };
}

/** Minimal function-call result item that the SDK accepts as input history. */
function toolOutputItem(name: string, output: string): AgentInputItem {
  return {
    type: "function_call_result",
    name,
    callId: `call_${name}`,
    status: "completed",
    output,
  };
}

/** Invoke one SDK tool the way the runner would, returning its output. */
async function invokeTool(
  agent: Agent,
  name: string,
  args: unknown,
): Promise<string> {
  const candidate = agent.tools.find(
    (entry) => entry.type === "function" && entry.name === name,
  );
  if (!candidate || candidate.type !== "function") {
    throw new Error(`Tool ${name} was not registered on the agent.`);
  }
  const result = await candidate.invoke(
    new RunContext(),
    JSON.stringify(args),
  );
  return typeof result === "string" ? result : JSON.stringify(result);
}

interface Harness {
  runAgent: ReturnType<typeof vi.fn<AgentRunnerLike>>;
  options: RequestLlmMoveOptions;
}

function harness(
  overrides: Partial<RequestLlmMoveOptions> = {},
): Harness {
  const runAgent = vi.fn<AgentRunnerLike>();
  const options: RequestLlmMoveOptions = {
    environment: stubEnvironment(),
    apiKey: "sk-test",
    system: "You are a cube solver.",
    input: "Solved cube. Pick one action.",
    runAgent,
    ...overrides,
  };
  return { runAgent, options };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("requestLlmMove (Agents SDK transport)", () => {
  it("returns the moved sequence immediately and reports usage + % achieved", async () => {
    const { runAgent, options } = harness();
    runAgent.mockImplementation(async ({ agent }) => {
      await invokeTool(agent, "move_cube", {
        moves: ["U", "R"],
        rationale: "Upper then right.",
      });
      return runResult({
        responseId: "resp_agentic_1",
        toolCalls: [
          {
            name: "move_cube",
            arguments: JSON.stringify({ moves: ["U", "R"] }),
          },
        ],
      });
    });

    const result = await requestLlmMove(options);

    expect(result.selectedActionId).toBe("UP_CW");
    expect(result.selectedMove).toBe("U");
    expect(result.moves).toEqual(["U", "R"]);
    expect(result.progressPercent).toBe(66);
    expect(result.selectedProbability).toBeNull();
    expect(result.confidence).toBeNull();
    expect(result.probabilities).toBeNull();
    expect(result.inputTokens).toBe(100);
    expect(result.outputTokens).toBe(10);
    expect(result.httpAttempts).toBe(1);
    expect(result.requestId).toBe("resp_agentic_1");
    expect(result.model).toBe(SUBQ_LLM_MODEL);
    expect(result.responseJson).toContain("move_cube");
    expect(result.responseJson).toContain("submittedMoves");
    expect(JSON.parse(result.transmittedRequest)).toMatchObject({
      reasoningEffort: "low",
      tools: ["move_cube"],
    });
    expect(runAgent).toHaveBeenCalledTimes(1);
  });

  it("executes move_cube locally and feeds its output into the forced run", async () => {
    const moveCube = vi.fn((moves: string[]) =>
      moves.every((m) => ["U", "U'", "U2", "R", "R'", "R2", "F", "F'", "F2", "D", "D'", "D2", "L", "L'", "L2", "B", "B'", "B2"].includes(m))
        ? { ...MOVE_CUBE_OK, appliedMoves: moves }
        : { ok: false as const, error: `Unknown move "${moves[0]}".` },
    );
    const { runAgent, options } = harness({
      environment: stubEnvironment({ moveCube }),
    });

    runAgent
      .mockImplementationOnce(async ({ agent }) => {
        const output = await invokeTool(agent, "move_cube", {
          moves: ["BOGUS"],
        });
        return runResult({
          toolCalls: [
            {
              name: "move_cube",
              arguments: JSON.stringify({ moves: ["BOGUS"] }),
              output,
            },
          ],
          outputItems: [toolOutputItem("move_cube", output)],
        });
      })
      .mockImplementationOnce(async ({ agent, input }) => {
        expect(Array.isArray(input)).toBe(true);
        expect(JSON.stringify(input)).toContain("Unknown move");
        await invokeTool(agent, "move_cube", { moves: ["U2"] });
        return runResult({
          usage: usage(50, 5),
          toolCalls: [
            {
              name: "move_cube",
              arguments: JSON.stringify({ moves: ["U2"] }),
            },
          ],
        });
      });

    const result = await requestLlmMove(options);

    expect(moveCube).toHaveBeenCalledWith(["BOGUS"]);
    expect(moveCube).toHaveBeenCalledWith(["U2"]);
    expect(result.selectedActionId).toBe("UP_180");
    expect(result.selectedMove).toBe("U2");
    expect(result.moves).toEqual(["U2"]);
    expect(result.inputTokens).toBe(150);
    expect(result.outputTokens).toBe(15);
    expect(result.httpAttempts).toBe(2);
    expect(runAgent).toHaveBeenCalledTimes(2);
  });

  it("ignores a move_cube call with invalid Singmaster moves (no fallback)", async () => {
    const { runAgent, options } = harness();
    runAgent.mockImplementation(async ({ agent }) => {
      await invokeTool(agent, "move_cube", { moves: ["NOT_A_MOVE"] });
      return runResult();
    });

    await expect(requestLlmMove(options)).rejects.toMatchObject({
      kind: "invalid_choice",
      message: expect.stringContaining("without a move_cube call"),
    });
    expect(runAgent).toHaveBeenCalledTimes(2);
  });

  it("gives up with invalid_choice when neither run calls move_cube", async () => {
    const { runAgent, options } = harness();
    runAgent.mockResolvedValue(runResult());

    await expect(requestLlmMove(options)).rejects.toMatchObject({
      kind: "invalid_choice",
      message: expect.stringContaining("Tool budget exhausted"),
    });
    expect(runAgent).toHaveBeenCalledTimes(2);
  });

  it("offers only move_cube in both runs, forcing it in the second", async () => {
    const { runAgent, options } = harness({ maxToolRounds: 8 });
    runAgent
      .mockImplementationOnce(async ({ agent, maxTurns }) => {
        expect(agent.tools.map((entry) => entry.name)).toEqual(["move_cube"]);
        expect(maxTurns).toBe(4);
        return runResult();
      })
      .mockImplementationOnce(async ({ agent, maxTurns }) => {
        expect(agent.tools.map((entry) => entry.name)).toEqual(["move_cube"]);
        expect(agent.instructions).toContain("MUST call move_cube");
        expect(maxTurns).toBe(4);
        await invokeTool(agent, "move_cube", { moves: ["U"] });
        return runResult();
      });

    const result = await requestLlmMove(options);

    expect(result.selectedActionId).toBe("UP_CW");
    expect(result.moves).toEqual(["U"]);
    expect(runAgent).toHaveBeenCalledTimes(2);
  });

  it("continues to the forced run when run 1 hits the turn limit", async () => {
    const moveCube = vi.fn((moves: string[]) =>
      moves.every((m) => ["U", "U'", "U2", "R", "R'", "R2", "F", "F'", "F2", "D", "D'", "D2", "L", "L'", "L2", "B", "B'", "B2"].includes(m))
        ? { ...MOVE_CUBE_OK, appliedMoves: moves }
        : { ok: false as const, error: `Unknown move "${moves[0]}".` },
    );
    const { runAgent, options } = harness({
      maxToolRounds: 4,
      environment: stubEnvironment({ moveCube }),
    });
    runAgent
      .mockImplementationOnce(async ({ agent }) => {
        await invokeTool(agent, "move_cube", { moves: ["BOGUS"] });
        throw Object.assign(new Error("Max turns exceeded"), {
          name: "MaxTurnsExceededError",
        });
      })
      .mockImplementationOnce(async ({ agent, input }) => {
        expect(typeof input).toBe("string");
        expect(input).toContain("TOOL RESULTS SO FAR");
        expect(input).toContain("Unknown move");
        await invokeTool(agent, "move_cube", { moves: ["U"] });
        return runResult();
      });

    const result = await requestLlmMove(options);

    expect(result.selectedActionId).toBe("UP_CW");
    expect(runAgent).toHaveBeenCalledTimes(2);
  });

  it("maps a 401-shaped SDK error to an auth SubQError", async () => {
    const unauthorized = Object.assign(new Error("Unauthorized"), {
      status: 401,
    });
    const { runAgent, options } = harness();
    runAgent.mockRejectedValue(unauthorized);

    const error = await requestLlmMove(options).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SubQError);
    expect((error as SubQError).kind).toBe("auth");
    expect((error as SubQError).status).toBe(401);
    expect((error as SubQError).cause).toBe(unauthorized);
  });

  it("defaults reasoning effort to low and forwards an override", async () => {
    const efforts: Array<string | null | undefined> = [];
    const captureEffort = async ({ agent }: { agent: Agent }) => {
      efforts.push(agent.modelSettings.reasoning?.effort);
      await invokeTool(agent, "move_cube", { moves: ["U"] });
      return runResult();
    };

    const defaults = harness();
    defaults.runAgent.mockImplementation(captureEffort);
    await requestLlmMove(defaults.options);

    const override = harness({ reasoningEffort: "high" });
    override.runAgent.mockImplementation(captureEffort);
    await requestLlmMove(override.options);

    expect(efforts).toEqual(["low", "high"]);
  });

  it("sends the stable prompt cache key and no output cap", async () => {
    const { runAgent, options } = harness();
    runAgent.mockImplementation(async ({ agent }) => {
      expect(agent.modelSettings.providerData?.prompt_cache_key).toBe(
        PROMPT_CACHE_KEY,
      );
      expect(agent.modelSettings.maxTokens).toBeUndefined();
      await invokeTool(agent, "move_cube", { moves: ["U"] });
      return runResult();
    });

    await requestLlmMove(options);
  });

  it("forwards a max output cap and omits reasoning for the default effort", async () => {
    const { runAgent, options } = harness({
      maxOutputTokens: 4096,
      reasoningEffort: "default",
    });
    runAgent.mockImplementation(async ({ agent }) => {
      expect(agent.modelSettings.maxTokens).toBe(4096);
      expect(agent.modelSettings.reasoning).toBeUndefined();
      await invokeTool(agent, "move_cube", { moves: ["U"] });
      return runResult();
    });

    await requestLlmMove(options);
  });

  it("sums cached input tokens across runs into responseJson", async () => {
    const { runAgent, options } = harness();
    runAgent
      .mockImplementationOnce(async () => runResult({ usage: usage(100, 10, 80) }))
      .mockImplementationOnce(async ({ agent }) => {
        await invokeTool(agent, "move_cube", { moves: ["U"] });
        return runResult({ usage: usage(50, 5, 20) });
      });

    const result = await requestLlmMove(options);

    expect(result.inputTokens).toBe(150);
    expect(JSON.parse(result.responseJson)).toMatchObject({
      cachedInputTokens: 100,
      submittedMoves: ["U"],
    });
  });

  it("never configures the SDK below the 600s Savant timeout floor", () => {
    expect(defaultCreateClientForTest(60_000, 2).timeout).toBe(600_000);
    expect(defaultCreateClientForTest(5_000, 2).timeout).toBe(600_000);
    expect(defaultCreateClientForTest(900_000, 2).timeout).toBe(900_000);
  });

  it("honours the Meta base URL and model when selected", async () => {
    expect(defaultCreateClientForTest(60_000, 2, META_LLM_BASE_URL).baseURL).toContain(
      "api.meta.ai/v1",
    );
    expect(defaultCreateClientForTest(60_000, 2, "https://api.meta.ai/v1/").baseURL).not.toContain(
      "//chat",
    );

    const { runAgent, options } = harness({
      baseUrl: META_LLM_BASE_URL,
      model: META_LLM_MODEL,
      providerLabel: "Meta Muse Ember",
    });
    runAgent.mockImplementationOnce(async ({ agent }) => {
      await invokeTool(agent, "move_cube", { moves: ["U"] });
      return runResult();
    });

    const result = await requestLlmMove(options);
    expect(result.model).toBe(META_LLM_MODEL);
    expect(JSON.parse(result.transmittedRequest)).toMatchObject({
      provider: "Meta Muse Ember",
      baseUrl: META_LLM_BASE_URL,
      model: META_LLM_MODEL,
    });
    // The SubQ prompt-cache key must not leak into Meta request bodies.
    const sawCacheKey = runAgent.mock.calls.some(([args]) => {
      const providerData = (args?.agent as unknown as { modelSettings?: { providerData?: unknown } } | undefined)
        ?.modelSettings?.providerData;
      return Boolean(providerData);
    });
    expect(sawCacheKey).toBe(false);
  });

  it("names the selected provider in auth errors", async () => {
    const { runAgent, options } = harness({
      providerLabel: "Meta Muse Ember",
    });
    runAgent.mockImplementationOnce(async () => {
      throw Object.assign(new Error("Unauthorized"), { status: 401 });
    });

    await expect(requestLlmMove(options)).rejects.toThrowError(/Meta Muse Ember/);
  });

  it("parses the chained response id back out of a stored response", () => {
    expect(
      readPreviousResponseId(
        JSON.stringify({ responseId: "resp_chain_1", telemetry: {} }),
      ),
    ).toBe("resp_chain_1");
    expect(
      readPreviousResponseId(
        JSON.stringify({ telemetry: { responseId: "resp_chain_2" } }),
      ),
    ).toBe("resp_chain_2");
    expect(readPreviousResponseId(JSON.stringify({ runs: [] }))).toBeNull();
    expect(readPreviousResponseId("not json")).toBeNull();
    expect(readPreviousResponseId(null)).toBeNull();
  });

  it("recovers the previous move_cube call and output for a chained turn", () => {
    const stored = JSON.stringify({
      responseId: "resp_prev",
      functionCalls: [
        {
          callId: "call_prev",
          name: "move_cube",
          arguments: JSON.stringify({ moves: ["U"] }),
          status: "completed",
        },
      ],
      toolOutput: JSON.stringify({ appliedMoves: ["U"], progressPercent: 78 }),
    });
    expect(readPreviousToolCall(stored)).toEqual({
      callId: "call_prev",
      name: "move_cube",
      output: JSON.stringify({ appliedMoves: ["U"], progressPercent: 78 }),
    });
    expect(
      readPreviousToolCall(
        JSON.stringify({
          functionCalls: [{ callId: "call_x", name: "move_cube", status: "incomplete" }],
          toolOutput: "{}",
        }),
      ),
    ).toBeNull();
  });

  it("SubQ Responses path: streams one turn, splits reasoning tokens, chains ids", async () => {
    const turn = vi.fn<SubqResponsesTurnFn>(async () => ({
      response: {
        id: "resp_subq_1",
        status: "completed",
        output: [
          { type: "reasoning", status: "completed" },
          {
            type: "function_call",
            call_id: "call_1",
            name: "move_cube",
            arguments: JSON.stringify({ moves: ["R", "U"] }),
            status: "completed",
          },
        ],
        usage: {
          input_tokens: 4000,
          input_tokens_details: { cached_tokens: 3900 },
          output_tokens: 300,
          output_tokens_details: { reasoning_tokens: 280 },
          total_tokens: 4300,
        },
      },
      usage: {
        input_tokens: 4000,
        input_tokens_details: { cached_tokens: 3900 },
        output_tokens: 300,
        output_tokens_details: { reasoning_tokens: 280 },
        total_tokens: 4300,
      },
      functionCalls: [
        {
          callId: "call_1",
          name: "move_cube",
          arguments: JSON.stringify({ moves: ["R", "U"] }),
          status: "completed",
        },
      ],
      timings: { ttftMs: 120, firstReasoningMs: 130, firstToolCallMs: 900 },
      finishReason: "completed",
      httpAttempts: 1,
    }));

    const result = await requestSubqResponsesMoveForTest({
      options: {
        environment: stubEnvironment(),
        apiKey: "sk-test",
        system: "You are a cube solver.",
        input: "FULL HISTORY PROMPT",
      },
      turn,
    });

    expect(result.model).toBe(SUBQ_LLM_MODEL);
    expect(result.moves).toEqual(["R", "U"]);
    expect(result.selectedActionId).toBe("RIGHT_CW");
    expect(result.inputTokens).toBe(4000);
    expect(result.outputTokens).toBe(300);
    expect(result.telemetry).toMatchObject({
      reasoningTokens: 280,
      visibleTokens: 20,
      cachedInputTokens: 3900,
      finishReason: "completed",
      responseId: "resp_subq_1",
      ttftMs: 120,
    });
    const parsed = JSON.parse(result.responseJson);
    expect(parsed.transport).toBe("responses-stream");
    expect(parsed.telemetry.responseId).toBe("resp_subq_1");
    // The stored response is readable back for the next turn's chaining.
    expect(readPreviousResponseId(result.responseJson)).toBe("resp_subq_1");
    expect(turn).toHaveBeenCalledTimes(1);
    expect(turn.mock.calls[0]![0].input).toBe("FULL HISTORY PROMPT");
    expect(turn.mock.calls[0]![0].previousResponseId ?? null).toBeNull();
  });

  it("SubQ Responses path: chained turns send only the compact input", async () => {
    const turn = vi.fn<SubqResponsesTurnFn>(async () => ({
      response: { id: "resp_subq_2", status: "completed", output: [] },
      usage: {
        input_tokens: 200,
        input_tokens_details: { cached_tokens: 150 },
        output_tokens: 40,
        output_tokens_details: { reasoning_tokens: 30 },
      },
      functionCalls: [
        {
          callId: "call_2",
          name: "move_cube",
          arguments: JSON.stringify({ moves: ["U"] }),
          status: "completed",
        },
      ],
      timings: { ttftMs: 80, firstReasoningMs: 90, firstToolCallMs: 700 },
      finishReason: "completed",
      httpAttempts: 1,
    }));

    const result = await requestSubqResponsesMoveForTest({
      options: {
        environment: stubEnvironment(),
        apiKey: "sk-test",
        system: "You are a cube solver.",
        input: "FULL HISTORY PROMPT THAT MUST NOT BE SENT",
        compactInput: "CONTINUATION TURN 3: currentState: XYZ",
        previousResponseId: "resp_subq_1",
        previousToolCall: {
          callId: "call_prev",
          name: "move_cube",
          output: JSON.stringify({ appliedMoves: ["R"], progressPercent: 70 }),
        },
      },
      turn,
    });

    expect(result.moves).toEqual(["U"]);
    expect(turn.mock.calls[0]![0].input).toEqual([
      {
        type: "function_call_output",
        call_id: "call_prev",
        output: JSON.stringify({ appliedMoves: ["R"], progressPercent: 70 }),
      },
      {
        role: "user",
        content: [
          { type: "input_text", text: "CONTINUATION TURN 3: currentState: XYZ" },
        ],
      },
    ]);
    expect(turn.mock.calls[0]![0].previousResponseId).toBe("resp_subq_1");
    expect(JSON.parse(result.transmittedRequest)).toMatchObject({
      chained: true,
      previousResponseId: "resp_subq_1",
      previousToolCallId: "call_prev",
    });
  });

  it("falls back to full history when a chained call has no stored output", async () => {
    const turn = vi.fn<SubqResponsesTurnFn>(async () => ({
      response: { id: "resp_fresh", status: "completed", output: [] },
      usage: { input_tokens: 100, output_tokens: 20 },
      functionCalls: [
        {
          callId: "call_fresh",
          name: "move_cube",
          arguments: JSON.stringify({ moves: ["D"] }),
          status: "completed",
        },
      ],
      timings: { ttftMs: 50, firstReasoningMs: 60, firstToolCallMs: 300 },
      finishReason: "completed",
      httpAttempts: 1,
    }));

    const result = await requestSubqResponsesMoveForTest({
      options: {
        environment: stubEnvironment(),
        apiKey: "sk-test",
        system: "You are a cube solver.",
        input: "FULL HISTORY PROMPT",
        compactInput: "CONTINUATION TURN 2",
        previousResponseId: "resp_without_output",
      },
      turn,
    });

    expect(result.moves).toEqual(["D"]);
    expect(turn.mock.calls[0]![0].input).toBe("FULL HISTORY PROMPT");
    expect(turn.mock.calls[0]![0].previousResponseId ?? null).toBeNull();
    expect(JSON.parse(result.transmittedRequest)).toMatchObject({ chained: false });
  });

  it("falls through to the forced run when run 1 times out", async () => {
    const { runAgent, options } = harness({ maxToolRounds: 4 });
    runAgent
      .mockImplementationOnce(async () => {
        throw Object.assign(new Error("Request timed out"), {
          name: "TimeoutError",
        });
      })
      .mockImplementationOnce(async ({ agent }) => {
        await invokeTool(agent, "move_cube", { moves: ["U"] });
        return runResult();
      });

    const result = await requestLlmMove(options);

    expect(result.selectedActionId).toBe("UP_CW");
    expect(result.moves).toEqual(["U"]);
    expect(runAgent).toHaveBeenCalledTimes(2);
  });

  it("SubQ Responses path: forwards reasoning effort and max output tokens", async () => {
    const turn = vi.fn<SubqResponsesTurnFn>(async () => ({
      response: { id: "resp_cfg", status: "completed", output: [] },
      usage: { input_tokens: 100, output_tokens: 20 },
      functionCalls: [
        {
          callId: "call_cfg",
          name: "move_cube",
          arguments: JSON.stringify({ moves: ["U"] }),
          status: "completed",
        },
      ],
      timings: { ttftMs: 40, firstReasoningMs: 50, firstToolCallMs: 300 },
      finishReason: "completed",
      httpAttempts: 1,
    }));

    const result = await requestSubqResponsesMoveForTest({
      options: {
        environment: stubEnvironment(),
        apiKey: "sk-test",
        system: "You are a cube solver.",
        input: "Solved cube.",
        reasoningEffort: "max",
        maxOutputTokens: 2048,
      },
      turn,
    });

    expect(turn.mock.calls[0]![0].reasoningEffort).toBe("max");
    expect(turn.mock.calls[0]![0].maxOutputTokens).toBe(2048);
    expect(JSON.parse(result.transmittedRequest)).toMatchObject({
      reasoningEffort: "max",
      maxOutputTokens: 2048,
    });
  });
});
