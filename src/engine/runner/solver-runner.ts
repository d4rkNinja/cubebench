import { cubeEngine } from "@/engine/cube/cube-engine";
import { moveToActionId } from "@/engine/cube/cube-moves";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import { buildDecisionRequest } from "@/engine/decision/request-builder";
import { buildLlmMovePrompt } from "@/engine/decision/llm-move-prompt";
import { createCubeEnvironment } from "@/engine/decision/cube-environment-tools";
import { acquireSessionLock } from "@/lib/session-lock";
import { newId } from "@/lib/ids";
import { estimateCostUsd } from "@/lib/pricing";
import {
  describeSubQError,
  isSubQError,
} from "@/providers/subq/subq-errors";
import {
  requestDecision,
  type RequestDecisionOptions,
} from "@/providers/subq/subq-client";
import {
  readPreviousResponseId,
  readPreviousToolCall,
  requestLlmMove,
  type ReasoningEffort,
  type RequestLlmMoveOptions,
} from "@/providers/subq/subq-llm";
import type { SessionRepository, StoredRequest } from "@/storage/repositories/types";
import { StaleSessionError } from "@/storage/repositories/types";
import type {
  DecisionRecord,
  MoveDecisionResult,
} from "@/types/decision";
import type { SolverSession, TerminationReason } from "@/types/session";
import { isTerminalStatus } from "@/types/session";
import { checkExecutionBudget } from "./execution-budget";
import {
  canStart,
  canStep,
  withError,
  withFinished,
  withPaused,
  withStarted,
} from "./session-machine";

export interface DecisionProvider {
  requestDecision(options: RequestDecisionOptions): Promise<MoveDecisionResult>;
}

export interface LlmDecisionProvider {
  requestMove(options: RequestLlmMoveOptions): Promise<MoveDecisionResult>;
}

export type SolverProvider = "decision" | "llm";

export interface RunnerCallbacks {
  onSession?: (session: SolverSession) => void;
  onDecision?: (event: {
    session: SolverSession;
    record: DecisionRecord;
    request: StoredRequest;
    result: MoveDecisionResult;
  }) => void;
  onError?: (error: unknown) => void;
  onRequestAttempt?: (event: {
    sessionId: string;
    attempt: number;
  }) => void;
}

export interface RunnerOptions {
  repository: SessionRepository;
  apiKey: string;
  client?: DecisionProvider;
  llmClient?: LlmDecisionProvider;
  provider?: SolverProvider;
  /**
   * LLM agent endpoint (LLM mode only). Lets the caller point the agent at
   * any OpenAI-compatible endpoint with an editable base URL, model name,
   * output cap and reasoning effort.
   */
  llmBaseUrl?: string;
  llmModel?: string;
  llmProviderLabel?: string;
  llmMaxOutputTokens?: number;
  llmMaxTokenWindow?: number;
  llmReasoningEffort?: ReasoningEffort;
  callbacks?: RunnerCallbacks;
  now?: () => number;
}

export class RunnerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RunnerError";
  }
}

interface ActiveRun {
  sessionId: string;
  controller: AbortController;
  pauseRequested: boolean;
  promise: Promise<void>;
}

const activeRuns = new Map<string, ActiveRun>();

const defaultClient: DecisionProvider = { requestDecision };
const defaultLlmClient: LlmDecisionProvider = { requestMove: requestLlmMove };

function requireApiKey(options: RunnerOptions): string {
  const key = options.apiKey.trim();
  if (!key) {
    const label = options.llmProviderLabel?.trim();
    throw new RunnerError(
      label && options.provider === "llm"
        ? `Enter a ${label} API key before starting the solver.`
        : "Enter a SubQ API key before starting the solver.",
    );
  }
  return key;
}

export function isSessionActive(sessionId: string): boolean {
  return activeRuns.has(sessionId);
}

export function isPauseRequested(sessionId: string): boolean {
  return activeRuns.get(sessionId)?.pauseRequested ?? false;
}

function now(options: RunnerOptions): number {
  return options.now?.() ?? Date.now();
}

async function persist(
  session: SolverSession,
  options: RunnerOptions,
): Promise<SolverSession> {
  const next = await options.repository.updateSession(
    session,
    session.revision,
  );
  options.callbacks?.onSession?.(next);
  return next;
}

async function finish(
  sessionId: string,
  status: "SOLVED" | "UNSOLVED" | "CANCELLED",
  reason: TerminationReason | null,
  options: RunnerOptions,
): Promise<void> {
  const latest = await options.repository.getSession(sessionId);
  if (!latest) return;
  if (isTerminalStatus(latest.status)) return;
  try {
    await persist(withFinished(latest, status, reason), options);
  } catch (error) {
    if (!(error instanceof StaleSessionError)) throw error;
  }
}

async function recordAttemptsOnCancelled(
  sessionId: string,
  attempts: number,
  options: RunnerOptions,
): Promise<void> {
  if (attempts <= 0) return;
  const latest = await options.repository.getSession(sessionId);
  if (!latest || latest.status !== "CANCELLED") return;
  try {
    await persist(
      {
        ...latest,
        requestCount: latest.requestCount + attempts,
        httpAttemptCount: latest.httpAttemptCount + attempts,
      },
      options,
    );
  } catch (error) {
    if (!(error instanceof StaleSessionError)) throw error;
  }
}

async function failSession(
  sessionId: string,
  error: unknown,
  attempts: number,
  options: RunnerOptions,
): Promise<void> {
  const latest = await options.repository.getSession(sessionId);
  if (!latest) return;
  if (latest.status === "CANCELLED") {
    await recordAttemptsOnCancelled(sessionId, attempts, options);
    return;
  }
  const message = describeSubQError(error);
  try {
    await persist(
      {
        ...withError(latest, message),
        requestCount: latest.requestCount + attempts,
        httpAttemptCount: latest.httpAttemptCount + attempts,
      },
      options,
    );
  } catch (persistError) {
    if (!(persistError instanceof StaleSessionError)) throw persistError;
  }
  options.callbacks?.onError?.(error);
}

async function runLoop(
  sessionId: string,
  options: RunnerOptions,
  mode: "continuous" | "single",
): Promise<void> {
  const run = activeRuns.get(sessionId);
  if (!run) throw new RunnerError("No active runner for this session.");
  const provider = options.provider ?? "decision";
  const client = options.client ?? defaultClient;
  const llmClient = options.llmClient ?? defaultLlmClient;
  const apiKey = requireApiKey(options);

  let session = await options.repository.getSession(sessionId);
  if (!session) throw new RunnerError("Session not found.");

  if (mode === "continuous") {
    if (!canStart(session) && session.status !== "RUNNING") {
      throw new RunnerError(
        `The session cannot start from status ${session.status}.`,
      );
    }
  } else if (!canStep(session) && session.status !== "RUNNING") {
    throw new RunnerError(`The session cannot step from status ${session.status}.`);
  }

  if (session.status !== "RUNNING") {
    try {
      session = await persist(withStarted(session, now(options)), options);
    } catch (error) {
      if (error instanceof StaleSessionError) return;
      throw error;
    }
  }

  while (true) {
    if (run.controller.signal.aborted) return;

    session = await options.repository.getSession(sessionId);
    if (!session) return;

    if (mode === "continuous" && session.status !== "RUNNING") return;
    if (
      mode === "single" &&
      !["RUNNING", "READY", "PAUSED", "INTERRUPTED"].includes(session.status)
    ) {
      return;
    }

    const currentState = cubeEngine.deserialize(session.currentFacelets);
    if (cubeEngine.isSolved(currentState)) {
      await finish(sessionId, "SOLVED", null, options);
      return;
    }

    const budget = checkExecutionBudget(session, now(options));
    if (budget.exceeded) {
      await finish(sessionId, "UNSOLVED", budget.reason, options);
      return;
    }

    if (run.pauseRequested && mode === "continuous") {
      try {
        await persist(withPaused(session, now(options)), options);
      } catch (error) {
        if (!(error instanceof StaleSessionError)) throw error;
      }
      return;
    }

    const records = await options.repository.getDecisions(sessionId);
    const memory = new DecisionMemory(
      sessionId,
      session.fixture.initialFacelets,
      records,
    );
    const requestId = newId();
    let attempts = 0;
    let result: MoveDecisionResult;

    try {
      if (provider === "llm") {
        const prompt = buildLlmMovePrompt(session, memory);
        // Stateful SubQ continuation: chain from the response id stored on
        // the previous committed step so reasoning replays server-side
        // instead of being rebuilt from a full-history prompt.
        let previousResponseId: string | null = null;
        let previousToolCall: RequestLlmMoveOptions["previousToolCall"] = null;
        if (prompt.turnIndex > 0) {
          const lastStep = records.length;
          for (let step = lastStep; step >= 1; step -= 1) {
            const stored = await options.repository.getRequest(sessionId, step);
            const responseId = readPreviousResponseId(stored?.responseJson);
            if (!responseId) continue;
            const toolCall = readPreviousToolCall(stored?.responseJson);
            // A chained Responses turn is valid only when the previous
            // function call has its stored output. Older/incomplete stored
            // turns fall back safely to the full-history prompt below.
            if (!toolCall) break;
            previousResponseId = responseId;
            previousToolCall = toolCall;
            break;
          }
        }
        result = await llmClient.requestMove({
          environment: createCubeEnvironment({
            currentState: session.currentFacelets,
            records,
          }),
          apiKey,
          baseUrl: options.llmBaseUrl,
          model: options.llmModel,
          providerLabel: options.llmProviderLabel,
          maxOutputTokens: options.llmMaxOutputTokens,
          maxTokenWindow: options.llmMaxTokenWindow,
          reasoningEffort: options.llmReasoningEffort,
          signal: run.controller.signal,
          timeoutMs: session.settings.requestTimeoutMs,
          maxRetries: session.settings.maxRetries,
          system: prompt.system,
          input: prompt.input,
          compactInput: prompt.compactInput,
          previousResponseId,
          previousToolCall,
          onAttempt: () => {
            attempts += 1;
            options.callbacks?.onRequestAttempt?.({ sessionId, attempt: attempts });
          },
        });
      } else {
        const request = buildDecisionRequest(session, memory);
        result = await client.requestDecision({
          requestBody: request,
          requestId,
          apiKey,
          signal: run.controller.signal,
          timeoutMs: session.settings.requestTimeoutMs,
          maxRetries: session.settings.maxRetries,
          onAttempt: () => {
            attempts += 1;
            options.callbacks?.onRequestAttempt?.({ sessionId, attempt: attempts });
          },
        });
      }
    } catch (error) {
      if (run.controller.signal.aborted) {
        await recordAttemptsOnCancelled(sessionId, attempts, options);
        return;
      }
      if (isSubQError(error) && error.kind === "aborted") {
        await recordAttemptsOnCancelled(sessionId, attempts, options);
        return;
      }
      await failSession(sessionId, error, attempts, options);
      return;
    }

    const latest = await options.repository.getSession(sessionId);
    if (
      !latest ||
      latest.id !== sessionId ||
      latest.revision !== session.revision
    ) {
      // A stale response must never modify a newer session.
      return;
    }
    if (run.controller.signal.aborted) {
      await recordAttemptsOnCancelled(sessionId, attempts, options);
      return;
    }
    if (mode === "continuous" && latest.status !== "RUNNING") return;
    if (
      mode === "single" &&
      !["RUNNING", "READY", "PAUSED", "INTERRUPTED"].includes(latest.status)
    ) {
      return;
    }

    // Budget is checked again against the exact sequence the model passed:
    // commit it only while the move budget still has room.
    const plannedMoves =
      result.moves && result.moves.length > 0
        ? result.moves
        : [result.selectedMove];
    if (
      latest.executedMoves.length + plannedMoves.length >
      latest.settings.budgets.maxMoves
    ) {
      await finish(sessionId, "UNSOLVED", "MOVE_LIMIT", options);
      return;
    }

    // The LLM move_cube path may return several moves at once; commit each
    // one exactly, in order, as its own decision record. Snap always
    // returns exactly one move.
    const movesToCommit =
      result.moves && result.moves.length > 0
        ? result.moves
        : [result.selectedMove];

    let currentFacelets = latest.currentFacelets;
    let allRecords = [...records];
    let currentSession = latest;
    let lastStateAfter: ReturnType<typeof cubeEngine.deserialize> | null =
      null;

    try {
      for (let moveIndex = 0; moveIndex < movesToCommit.length; moveIndex += 1) {
        const move = movesToCommit[moveIndex]!;
        const stateBeforeState = cubeEngine.deserialize(currentFacelets);
        const stateAfterState = cubeEngine.applyMove(stateBeforeState, move);
        lastStateAfter = stateAfterState;
        const step = allRecords.length + 1;
        const firstOfBatch = moveIndex === 0;
        const record: Omit<DecisionRecord, "id"> = {
          sessionId,
          step,
          stateBefore: currentFacelets,
          selectedActionId: firstOfBatch
            ? result.selectedActionId
            : moveToActionId(move),
          selectedMove: move,
          stateAfter: stateAfterState.facelets,
          selectedProbability: firstOfBatch ? result.selectedProbability : null,
          confidence: firstOfBatch ? result.confidence : null,
          latencyMs: firstOfBatch ? result.latencyMs : 0,
          inputTokens: firstOfBatch ? result.inputTokens : 0,
          outputTokens: firstOfBatch ? result.outputTokens : 0,
          timestamp: now(options),
          probabilities: firstOfBatch ? result.probabilities : null,
          model: result.model,
        };
        const storedRequest: Omit<StoredRequest, "id"> = {
          sessionId,
          step,
          requestId: firstOfBatch ? requestId : `${requestId}#${moveIndex}`,
          requestJson: result.transmittedRequest,
          responseJson: result.responseJson,
          transmittedAt: now(options),
        };
        const isLast = moveIndex === movesToCommit.length - 1;
        const totalInputTokens =
          currentSession.totalInputTokens +
          (firstOfBatch ? result.inputTokens : 0);
        const nextSession: SolverSession = {
          ...currentSession,
          currentFacelets: stateAfterState.facelets,
          executedMoves: [...currentSession.executedMoves, move],
          requestCount:
            currentSession.requestCount +
            (firstOfBatch ? Math.max(1, attempts) : 0),
          httpAttemptCount:
            currentSession.httpAttemptCount +
            (firstOfBatch ? Math.max(1, attempts) : 0),
          totalInputTokens,
          totalOutputTokens:
            currentSession.totalOutputTokens +
            (firstOfBatch ? result.outputTokens : 0),
          totalLatencyMs:
            currentSession.totalLatencyMs +
            (firstOfBatch ? result.latencyMs : 0),
          estimatedCostUsd: estimateCostUsd(
            totalInputTokens,
            currentSession.pricing,
          ),
          updatedAt: now(options),
        };
        const memoryAfter = new DecisionMemory(
          sessionId,
          latest.fixture.initialFacelets,
          [...allRecords, { ...record }],
        );

        const committed = await options.repository.commitDecision({
          sessionId,
          expectedRevision: currentSession.revision,
          sessionAfter: nextSession,
          record,
          request: storedRequest,
          visits: memoryAfter.toVisitRecords(),
          transitions: memoryAfter.toTransitionRecords(),
          cycles: memoryAfter.toCycleRecords(),
        });

        allRecords = [...allRecords, { ...record }];
        currentFacelets = stateAfterState.facelets;
        currentSession = committed;

        options.callbacks?.onSession?.(committed);
        options.callbacks?.onDecision?.({
          session: committed,
          record: { ...record },
          request: { ...storedRequest },
          result: isLast
            ? result
            : {
                ...result,
                selectedMove: move,
                selectedActionId: record.selectedActionId,
              },
        });
      }
    } catch (error) {
      if (error instanceof StaleSessionError) return;
      throw error;
    }

    if (lastStateAfter && cubeEngine.isSolved(lastStateAfter)) {
      await finish(sessionId, "SOLVED", null, options);
      return;
    }

    if (mode === "single") {
      try {
        await persist(withPaused(currentSession, now(options)), options);
      } catch (error) {
        if (!(error instanceof StaleSessionError)) throw error;
      }
      return;
    }

    if (run.pauseRequested) {
      try {
        await persist(withPaused(currentSession, now(options)), options);
      } catch (error) {
        if (!(error instanceof StaleSessionError)) throw error;
      }
      return;
    }
  }
}

function launch(
  sessionId: string,
  options: RunnerOptions,
  mode: "continuous" | "single",
): Promise<void> {
  if (activeRuns.has(sessionId)) {
    throw new RunnerError(
      "This session already has an active inference. Only one is allowed.",
    );
  }
  const run: ActiveRun = {
    sessionId,
    controller: new AbortController(),
    pauseRequested: false,
    promise: Promise.resolve(),
  };
  activeRuns.set(sessionId, run);

  run.promise = (async () => {
    let release: (() => void) | null = null;
    try {
      release = await acquireSessionLock(sessionId);
      await runLoop(sessionId, options, mode);
    } finally {
      release?.();
      if (activeRuns.get(sessionId) === run) activeRuns.delete(sessionId);
    }
  })();

  return run.promise;
}

export function startSessionRun(
  sessionId: string,
  options: RunnerOptions,
): Promise<void> {
  return launch(sessionId, options, "continuous");
}

export function stepSessionOnce(
  sessionId: string,
  options: RunnerOptions,
): Promise<void> {
  return launch(sessionId, options, "single");
}

export function pauseSessionRun(sessionId: string): void {
  const run = activeRuns.get(sessionId);
  if (run) run.pauseRequested = true;
}

export async function stopSessionRun(
  sessionId: string,
  options: RunnerOptions,
): Promise<SolverSession | undefined> {
  const run = activeRuns.get(sessionId);
  run?.controller.abort();
  const session = await options.repository.getSession(sessionId);
  if (!session) return undefined;
  if (
    session.status === "RUNNING" ||
    session.status === "PAUSED" ||
    session.status === "INTERRUPTED"
  ) {
    const next = await options.repository.updateSession(
      withFinished(session, "CANCELLED", "USER_CANCELLED"),
      session.revision,
    );
    options.callbacks?.onSession?.(next);
    return next;
  }
  return session;
}

export async function waitForSessionRun(
  sessionId: string,
): Promise<void> {
  const run = activeRuns.get(sessionId);
  if (run) await run.promise;
}
