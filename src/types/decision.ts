import type { CubieState, FaceGrids } from "@/engine/cube/cube-state";
import type { ActionId, CubeMove } from "@/engine/cube/cube-moves";

export interface DecisionRecord {
  id?: number;
  sessionId: string;
  step: number;
  stateBefore: string;
  selectedActionId: string;
  selectedMove: CubeMove;
  stateAfter: string;
  selectedProbability: number | null;
  confidence: number | null;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  timestamp: number;
  probabilities: Record<string, number> | null;
  model: string;
}

export interface StateVisit {
  sessionId: string;
  state: string;
  firstVisitedAtStep: number;
  lastVisitedAtStep: number;
  visitCount: number;
}

export interface TransitionMemory {
  sessionId: string;
  stateBefore: string;
  actionId: string;
  stateAfter: string;
  executionCount: number;
  executionSteps: number[];
}

export type CycleKind =
  | "state_repeat"
  | "identical_actions"
  | "immediate_inverse";

export interface DetectedCycle {
  id?: number;
  sessionId: string;
  startStep: number;
  endStep: number;
  startingState: string;
  endingState: string;
  actions: CubeMove[];
  cycleLength: number;
  occurrences: number;
  kind?: CycleKind;
  note?: string;
}

export interface CandidateObservations {
  previousVisits: number;
  lastVisitedAtStep: number | null;
  timesActionPreviouslyTakenFromThisState: number;
  returnsToPreviousState: boolean;
  /** Factual comparison with the target state, not a score or ranking. */
  reachesTarget: boolean;
}

export interface DecisionCandidate {
  actionId: ActionId;
  move: CubeMove;
  resultingState: {
    facelets: string;
    faces: FaceGrids;
    cubies: CubieState;
  };
  observations: CandidateObservations;
}

export interface DecisionRequest {
  model: string;
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
}

export interface SubQChoiceAnswer {
  type: "choice";
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
}

export interface SubQResponse {
  model: string;
  answers: {
    next_move: SubQChoiceAnswer;
  };
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}

/**
 * Raw provider latency breakdown for one model turn. `outputTokens` in the
 * parent result includes reasoning; `reasoningTokens`/`visibleTokens` split
 * it so perceived throughput can be diagnosed (the Agents SDK result does
 * not expose the split, so reasoning counts may be null there).
 */
export interface LlmLatencyTelemetry {
  /** Ms from request start to the first streamed event (TTFT proxy). */
  ttftMs?: number | null;
  /** Ms from request start until reasoning started (first reasoning event). */
  firstReasoningMs?: number | null;
  /** Ms from request start until the function-call arguments completed. */
  firstToolCallMs?: number | null;
  /** Local tool execution time in ms. */
  toolExecutionMs?: number | null;
  /** Hidden reasoning tokens reported by the provider. */
  reasoningTokens?: number | null;
  /** Visible output tokens (output minus reasoning when both are known). */
  visibleTokens?: number | null;
  /** Input tokens served from the provider cache. */
  cachedInputTokens?: number | null;
  /** Provider finish/status value, e.g. "completed" or "stop". */
  finishReason?: string | null;
  /** Server response id, used to chain stateful turns. */
  responseId?: string | null;
}

/**
 * Provider-neutral result of one model turn: exactly one legal action.
 * The SubQ Snap choice flow and the Savant text flow both produce this.
 *
 * `moves` is the full model-chosen sequence (the LLM `move_cube` path may
 * pass several moves at once). `progressPercent` is the descriptive
 * sticker-match percentage of the cube AFTER those moves are applied.
 * For Snap, `moves` has exactly one entry.
 */
export interface MoveDecisionResult {
  requestId: string;
  model: string;
  selectedActionId: string;
  selectedMove: CubeMove;
  moves?: CubeMove[];
  progressPercent?: number;
  selectedProbability: number | null;
  confidence: number | null;
  probabilities: Record<string, number> | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  transmittedRequest: string;
  responseJson: string;
  httpAttempts: number;
  /** Raw latency/usage telemetry (LLM paths). Persisted inside responseJson. */
  telemetry?: LlmLatencyTelemetry;
}

export interface SubQDecisionResult extends MoveDecisionResult {
  response: SubQResponse;
}
