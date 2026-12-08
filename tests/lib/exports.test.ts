import { describe, expect, it } from "vitest";
import { generateFixture } from "@/engine/benchmark/fixtures";
import { cubeEngine } from "@/engine/cube/cube-engine";
import { moveToActionId } from "@/engine/cube/cube-moves";
import { createSolverSession } from "@/engine/runner/session-machine";
import {
  buildDecisionsJsonl,
  buildMetricsCsv,
  buildSessionReport,
  buildSummaryMarkdown,
} from "@/lib/exports";
import { DEFAULT_BUDGETS, type SessionSettings } from "@/types/session";
import { SUBQ_MODEL } from "@/types/subq";
import type { DecisionRecord } from "@/types/decision";

const settings: SessionSettings = {
  difficulty: 3,
  budgets: { ...DEFAULT_BUDGETS },
  requestTimeoutMs: 60_000,
  maxRetries: 2,
};

function makeRun() {
  const fixture = generateFixture(3, 12345);
  const session = createSolverSession(fixture, settings);
  const move1 = fixture.scramble[0]!;
  const move2 = fixture.scramble[1]!;
  const state1 = cubeEngine.serialize(
    cubeEngine.applyMove(cubeEngine.deserialize(session.currentFacelets), move1),
  );
  const state2 = cubeEngine.serialize(
    cubeEngine.applyMove(cubeEngine.deserialize(state1), move2),
  );

  const records: DecisionRecord[] = [
    {
      sessionId: session.id,
      step: 1,
      stateBefore: session.currentFacelets,
      selectedActionId: moveToActionId(move1),
      selectedMove: move1,
      stateAfter: state1,
      selectedProbability: 0.18,
      confidence: 0.42,
      latencyMs: 220,
      inputTokens: 1200,
      outputTokens: 0,
      timestamp: 1_700_000_000_000,
      probabilities: { UP_CW: 0.18 },
      model: SUBQ_MODEL,
    },
    {
      sessionId: session.id,
      step: 2,
      stateBefore: state1,
      selectedActionId: moveToActionId(move2),
      selectedMove: move2,
      stateAfter: state2,
      selectedProbability: 0.22,
      confidence: 0.51,
      latencyMs: 310,
      inputTokens: 1400,
      outputTokens: 0,
      timestamp: 1_700_000_001_000,
      probabilities: { RIGHT_CW: 0.22 },
      model: SUBQ_MODEL,
    },
  ];

  const run = {
    ...session,
    currentFacelets: state2,
    executedMoves: [move1, move2],
    requestCount: 2,
    totalInputTokens: 2600,
    totalLatencyMs: 530,
    estimatedCostUsd: 0.000104,
    status: "PAUSED" as const,
  };

  return { run, records };
}

describe("exports", () => {
  it("builds a sanitized JSON session report", () => {
    const { run, records } = makeRun();
    const report = buildSessionReport({ session: run, records });
    const runSection = report.run as {
      fixture: Record<string, unknown>;
      metrics: { moves: number; requests: number };
    };

    expect(report.schema).toBe("cubebench.session-report.v1");
    expect(runSection.fixture).toEqual({ scrambleLength: 3, seed: 12345 });
    expect(runSection.fixture).not.toHaveProperty("scramble");
    expect(runSection.metrics.moves).toBe(2);
    expect(runSection.metrics.requests).toBe(2);
    expect(report.decisions).toHaveLength(2);
    expect(report.sanitization).toMatchObject({
      apiKeyIncluded: false,
      originalScrambleIncluded: false,
    });
    expect(JSON.stringify(report)).not.toContain("sk-");
  });

  it("writes one JSON object per decision line", () => {
    const { run, records } = makeRun();
    const lines = buildDecisionsJsonl(records).split("\n");
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      expect(parsed.sessionId).toBeUndefined();
      expect(parsed.selectedActionId).toBeTypeOf("string");
      expect(parsed.stateAfter).toBeTypeOf("string");
    }
    expect(buildDecisionsJsonl(records)).not.toContain("sk-");
    expect(run.id).toBeTruthy();
  });

  it("writes CSV metrics with a session comment and a row per decision", () => {
    const { run, records } = makeRun();
    const csv = buildMetricsCsv(run, records);
    const lines = csv.split("\n");
    expect(lines[0]).toContain(`# session ${run.id}`);
    expect(lines[1]).toBe(
      "step,action_id,move,selected_probability,confidence,latency_ms,input_tokens,output_tokens,state_before,state_after",
    );
    expect(lines).toHaveLength(4);
    expect(lines[2]).toContain(",220,1200,0,");
  });

  it("writes a Markdown summary with the actual run numbers", () => {
    const { run, records } = makeRun();
    const markdown = buildSummaryMarkdown(run, records);
    expect(markdown).toContain(`# CubeBench run ${run.id.slice(0, 8)}`);
    expect(markdown).toContain("| moves | 2 |");
    expect(markdown).toContain("| requests | 2 |");
    expect(markdown).toContain("| unique states |");
    expect(markdown).toContain("| 1 |");
    expect(markdown).not.toContain("sk-");
  });
});
