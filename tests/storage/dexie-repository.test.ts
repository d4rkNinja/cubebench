import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateFixture } from "@/engine/benchmark/fixtures";
import { cubeEngine } from "@/engine/cube/cube-engine";
import { moveToActionId } from "@/engine/cube/cube-moves";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import { createSolverSession } from "@/engine/runner/session-machine";
import { CubeBenchDatabase } from "@/storage/database";
import { DexieSessionRepository } from "@/storage/repositories/dexie-repository";
import {
  StaleSessionError,
  type CommitDecisionInput,
} from "@/storage/repositories/types";
import { DEFAULT_BUDGETS, type SessionSettings } from "@/types/session";
import { SUBQ_MODEL } from "@/types/subq";

const settings: SessionSettings = {
  difficulty: 1,
  budgets: { ...DEFAULT_BUDGETS },
  requestTimeoutMs: 60_000,
  maxRetries: 2,
};

let db: CubeBenchDatabase;
let repository: DexieSessionRepository;

beforeEach(async () => {
  db = new CubeBenchDatabase();
  await db.delete();
  await db.open();
  repository = new DexieSessionRepository(db);
});

afterEach(async () => {
  await db.delete();
});

async function setupCommit(): Promise<{
  input: CommitDecisionInput;
  sessionId: string;
  stateAfter: string;
  memory: DecisionMemory;
}> {
  const fixture = generateFixture(1, 777);
  const session = createSolverSession(fixture, settings);
  await repository.createSession(session);

  const move = fixture.scramble[0]!;
  const stateAfter = cubeEngine.serialize(
    cubeEngine.applyMove(cubeEngine.deserialize(session.currentFacelets), move),
  );
  const record = {
    sessionId: session.id,
    step: 1,
    stateBefore: session.currentFacelets,
    selectedActionId: moveToActionId(move),
    selectedMove: move,
    stateAfter,
    selectedProbability: 0.2,
    confidence: 0.4,
    latencyMs: 100,
    inputTokens: 500,
    outputTokens: 0,
    timestamp: Date.now(),
    probabilities: { UP_CW: 0.2 },
    model: SUBQ_MODEL,
  };
  const memory = new DecisionMemory(
    session.id,
    session.fixture.initialFacelets,
    [record],
  );

  return {
    sessionId: session.id,
    stateAfter,
    memory,
    input: {
      sessionId: session.id,
      expectedRevision: session.revision,
      sessionAfter: {
        ...session,
        status: "PAUSED",
        currentFacelets: stateAfter,
        executedMoves: [move],
        requestCount: 1,
        totalInputTokens: 500,
      },
      record,
      request: {
        sessionId: session.id,
        step: 1,
        requestId: "req-1",
        requestJson: JSON.stringify({ model: SUBQ_MODEL }),
        responseJson: JSON.stringify({ model: SUBQ_MODEL }),
        transmittedAt: Date.now(),
      },
      visits: memory.toVisitRecords(),
      transitions: memory.toTransitionRecords(),
      cycles: memory.toCycleRecords(),
    },
  };
}

describe("DexieSessionRepository", () => {
  it("commits the decision, request, memory tables and session atomically", async () => {
    const { input, sessionId, stateAfter, memory } = await setupCommit();

    const committed = await repository.commitDecision(input);

    expect(committed.revision).toBe(1);
    expect(committed.currentFacelets).toBe(stateAfter);
    expect(await repository.getDecisions(sessionId)).toHaveLength(1);
    expect(await repository.getRequest(sessionId, 1)).toMatchObject({
      requestId: "req-1",
    });
    expect(await repository.getVisits(sessionId)).toHaveLength(
      memory.visits.size,
    );
    expect(await repository.getTransitions(sessionId)).toHaveLength(
      memory.transitions.size,
    );
    expect(await repository.getSession(sessionId)).toMatchObject({
      revision: 1,
      currentFacelets: stateAfter,
    });
  });

  it("rejects a stale commit without writing any row", async () => {
    const { input, sessionId } = await setupCommit();
    await repository.commitDecision(input);

    await expect(repository.commitDecision(input)).rejects.toBeInstanceOf(
      StaleSessionError,
    );

    expect(await repository.getDecisions(sessionId)).toHaveLength(1);
    expect(await repository.getVisits(sessionId)).toHaveLength(
      input.visits.length,
    );
    expect((await repository.getSession(sessionId))?.revision).toBe(1);
  });

  it("rejects an update based on an old revision", async () => {
    const { sessionId } = await setupCommit();
    const current = (await repository.getSession(sessionId))!;
    const updated = await repository.updateSession(
      { ...current, status: "PAUSED" },
      current.revision,
    );
    expect(updated.revision).toBe(1);

    await expect(
      repository.updateSession({ ...current, status: "READY" }, 0),
    ).rejects.toBeInstanceOf(StaleSessionError);
  });

  it("deletes every table for a session", async () => {
    const { input, sessionId } = await setupCommit();
    await repository.commitDecision(input);

    await repository.deleteSession(sessionId);

    expect(await repository.getSession(sessionId)).toBeUndefined();
    expect(await repository.getDecisions(sessionId)).toHaveLength(0);
    expect(await repository.getRequest(sessionId, 1)).toBeUndefined();
    expect(await repository.getVisits(sessionId)).toHaveLength(0);
    expect(await repository.getTransitions(sessionId)).toHaveLength(0);
    expect(await repository.getCycles(sessionId)).toHaveLength(0);
  });
});
