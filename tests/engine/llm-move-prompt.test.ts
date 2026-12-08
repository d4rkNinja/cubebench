import { describe, expect, it } from "vitest";
import { generateFixture } from "@/engine/benchmark/fixtures";
import { ACTION_IDS } from "@/engine/cube/cube-moves";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import {
  buildLlmMovePrompt,
  LLM_SYSTEM_PROMPT,
} from "@/engine/decision/llm-move-prompt";
import { createSolverSession } from "@/engine/runner/session-machine";
import { DEFAULT_BUDGETS, type SessionSettings } from "@/types/session";

const settings: SessionSettings = {
  difficulty: 2,
  budgets: { ...DEFAULT_BUDGETS },
  requestTimeoutMs: 60_000,
  maxRetries: 2,
};

function setup() {
  const session = createSolverSession(generateFixture(2, 777), settings);
  const memory = new DecisionMemory(
    session.id,
    session.fixture.initialFacelets,
    [],
  );
  return { session, memory };
}

describe("buildLlmMovePrompt", () => {
  it("lists all 18 identifiers, includes the solving guide, and commits via submit_move", () => {
    const { session, memory } = setup();
    const prompt = buildLlmMovePrompt(session, memory);

    for (const id of ACTION_IDS) {
      expect(prompt.input).toContain(id);
    }
    expect(prompt.input).toContain("LEGAL ACTIONS:");
    expect(prompt.input).toContain(session.currentFacelets);
    expect(prompt.system).toBe(LLM_SYSTEM_PROMPT);
    expect(prompt.system).toContain("move_cube");
    expect(prompt.input).toContain("move_cube");
    expect(prompt.input).toContain("% achieved");
    expect(prompt.input).toContain("SOLVING GUIDE");
    expect(prompt.input).toContain("WHITE CROSS");
    expect(prompt.input).toContain("STAGE 7");
    expect(prompt.input).toContain("STATE HISTORY");
    expect(prompt.input).toContain("% achieved");
  });

  it("exposes a compact continuation input once moves have been executed", () => {
    const { session, memory } = setup();
    expect(buildLlmMovePrompt(session, memory).compactInput).toBeUndefined();
    expect(buildLlmMovePrompt(session, memory).turnIndex).toBe(0);

    const withRecord = new DecisionMemory(session.id, session.fixture.initialFacelets, [
      {
        sessionId: session.id,
        step: 1,
        stateBefore: session.currentFacelets,
        selectedActionId: "UP_CW",
        selectedMove: "U",
        stateAfter: session.currentFacelets,
        selectedProbability: null,
        confidence: null,
        latencyMs: 1,
        inputTokens: 1,
        outputTokens: 1,
        timestamp: 1,
        probabilities: null,
        model: "subq-savant-1.4",
      },
    ]);
    const prompt = buildLlmMovePrompt(session, withRecord);
    expect(prompt.turnIndex).toBe(1);
    expect(prompt.compactInput).toContain("CONTINUATION TURN 1");
    expect(prompt.compactInput).toContain(session.currentFacelets);
  });

  it("never includes the original scramble sequence", () => {
    const { session, memory } = setup();
    const prompt = buildLlmMovePrompt(session, memory);
    const combined = `${prompt.system}\n${prompt.input}`;

    expect(session.fixture.scramble.length).toBe(2);
    expect(combined).not.toContain(
      JSON.stringify(session.fixture.scramble),
    );
    expect(combined).not.toContain('"scramble"');
  });
});
