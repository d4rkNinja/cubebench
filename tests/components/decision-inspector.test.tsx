import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DecisionInspector } from "@/features/playground/DecisionInspector";
import { MemoryPanel } from "@/features/playground/MemoryPanel";
import { generateFixture } from "@/engine/benchmark/fixtures";
import { cubeEngine } from "@/engine/cube/cube-engine";
import { ACTION_IDS, moveToActionId } from "@/engine/cube/cube-moves";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import { createSolverSession } from "@/engine/runner/session-machine";
import { DEFAULT_BUDGETS } from "@/types/session";
import { SUBQ_MODEL } from "@/types/subq";
import type { DecisionRecord } from "@/types/decision";

function makeRun() {
  const fixture = generateFixture(1, 2024);
  const session = createSolverSession(fixture, {
    difficulty: 1,
    budgets: { ...DEFAULT_BUDGETS },
    requestTimeoutMs: 60_000,
    maxRetries: 2,
  });
  const move = fixture.scramble[0]!;
  const stateAfter = cubeEngine.serialize(
    cubeEngine.applyMove(cubeEngine.deserialize(session.currentFacelets), move),
  );
  const probabilities = Object.fromEntries(
    ACTION_IDS.map((id) => [id, 1 / 18]),
  );
  const actionId = moveToActionId(move);
  probabilities[actionId] = 0.36;
  const record: DecisionRecord = {
    sessionId: session.id,
    step: 1,
    stateBefore: session.currentFacelets,
    selectedActionId: actionId,
    selectedMove: move,
    stateAfter,
    selectedProbability: 0.36,
    confidence: 0.58,
    latencyMs: 240,
    inputTokens: 1500,
    outputTokens: 0,
    timestamp: Date.now(),
    probabilities,
    model: SUBQ_MODEL,
  };
  return { session, record, actionId };
}

describe("DecisionInspector", () => {
  it("shows the chosen action, probabilities, and all 18 candidate successors", async () => {
    const user = userEvent.setup();
    const { session, record, actionId } = makeRun();

    render(
      <DecisionInspector
        session={session}
        records={[record]}
        selectedStep={null}
      />,
    );

    expect(screen.getAllByText(actionId).length).toBeGreaterThan(0);
    expect(screen.getAllByText("36.00%").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/18 actions/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("tab", { name: /Candidates/i }));

    expect(screen.getByText("SubQ choice")).toBeVisible();
    expect(screen.getByTestId("cube-net")).toBeVisible();
    expect(screen.getByText(/All 18 successors/)).toBeVisible();
  });

  it("shows memory coverage and repetition facts", () => {
    const { session, record } = makeRun();
    const memory = new DecisionMemory(
      session.id,
      session.fixture.initialFacelets,
      [record],
    );

    render(<MemoryPanel memory={memory} session={session} />);

    expect(screen.getByText(/included in next request/)).toBeVisible();
    expect(screen.getByText("unique states")).toBeVisible();
    expect(screen.getByText("1/1 transitions · 2 visits · 0/0 cycles")).toBeVisible();
    expect(screen.getByText("detected cycles (0)")).toBeVisible();
  });
});
