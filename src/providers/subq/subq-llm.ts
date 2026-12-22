import {
  Agent,
  MaxTurnsExceededError,
  OpenAIProvider,
  run,
  setTracingDisabled,
  tool,
  type AgentInputItem,
  type FunctionTool,
  type Model,
  type RunResult,
  type Tool,
} from "@openai/agents";
import OpenAI from "openai";
import {
  getActionByMove,
  isCubeMove,
} from "@/engine/cube/cube-moves";
import {
  MOVE_CUBE_TOOL,
  type CubeEnvironment,
  type ToolParameterSchema,
} from "@/engine/decision/cube-environment-tools";
import { stickerMatch } from "@/engine/cube/cube-metrics";
import { newId } from "@/lib/ids";
import type {
  CubeMove,
} from "@/engine/cube/cube-moves";
import type {
  LlmLatencyTelemetry,
  SubQDecisionResult,
  SubQResponse,
} from "@/types/decision";
import {
  DEFAULT_REASONING_EFFORT,
  normalizeBaseUrl,
  SUBQ_LLM_BASE_URL,
  SUBQ_LLM_MODEL,
  type ReasoningEffort,
} from "@/types/subq";
import { SubQError } from "./subq-errors";

export type { ReasoningEffort };

/** One model-requested tool call, with the output the tool produced, if any. */
export interface AgentToolCallLog {
  name: string;
  arguments: string;
  output?: string;
}

/** Token/request usage for one agent run. */
export interface AgentRunUsage {
  inputTokens: number;
  outputTokens: number;
  requests: number;
  /** Input tokens served from the provider's prompt cache. */
  cachedInputTokens: number;
}

/**
 * Everything requestLlmMove consumes from one agent run. The default
 * implementation adapts an Agents SDK `RunResult` to this shape; tests inject
 * a fake runner implementing the same contract.
 */
export interface AgentRunLike {
  /** Tool calls requested by the model during the run, in order. */
  toolCalls: AgentToolCallLog[];
  /** Usage for the run. Omitted usage counts as zero. */
  usage?: AgentRunUsage;
  /** Conversation items produced by the run, usable as the next run's input. */
  outputItems?: AgentInputItem[];
  /** Provider response id, when the transport exposes one. */
  responseId?: string;
  /** Final text (or tool) output of the run, when it produced one. */
  finalOutput?: string;
  /** Opaque raw result kept for `response` on the decision result. */
  raw?: unknown;
}

export interface AgentRunArgs {
  agent: Agent;
  input: string | AgentInputItem[];
  maxTurns: number;
  signal?: AbortSignal;
}

/** Injectable seam: mirrors `run(agent, input, { signal, maxTurns })`. */
export type AgentRunnerLike = (args: AgentRunArgs) => Promise<AgentRunLike>;

export interface RequestLlmMoveOptions {
  /** Cube environment behind the single move_cube tool. */
  environment: CubeEnvironment;
  apiKey: string;
  /**
   * OpenAI-compatible base URL for the chosen LLM provider. Defaults to SubQ
   * Savant; the Meta preset uses https://api.meta.ai/v1.
   */
  baseUrl?: string;
  /**
   * Model id for the chosen provider. Defaults to SUBQ_LLM_MODEL; the Meta
   * preset uses muse-ember-1.1.
   */
  model?: string;
  /** Human-readable provider name for error messages. Defaults to "SubQ". */
  providerLabel?: string;
  /**
   * Prompt-cache key override. Defaults to PROMPT_CACHE_KEY for SubQ base
   * URLs and none otherwise (other OpenAI-compatible providers may reject
   * the unknown field). Pass `false` to force off, or a string to force on.
   */
  promptCacheKey?: string | false;
  /**
   * System prompt for the agent. This is the cached prefix: it is identical
   * on every turn, so the provider can reuse it across requests (see
   * PROMPT_CACHE_KEY).
   */
  system: string;
  /**
   * User prompt: cube state, legal actions and instructions. Conversation
   * history from earlier runs is appended after it as user-message items.
   */
  input: string;
  /**
   * Compact follow-up input for a stateful continuation turn (current state
   * + loop facts). Used only when `previousResponseId` chains to a prior
   * SubQ turn; the server replays the earlier reasoning itself.
   */
  compactInput?: string;
  /**
   * Prior Responses API response id to continue from. When set, the direct
   * path sends `compactInput` (plus resend `instructions`/`tools`) instead
   * of rebuilding the full history every turn.
   */
  previousResponseId?: string | null;
  /**
   * Tool output for the function call in `previousResponseId`. Responses
   * providers require this result before the next model turn; without it
   * Meta rejects the continuation with "No tool output found".
   */
  previousToolCall?: {
    callId: string;
    name: string;
    output: string;
  } | null;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxRetries?: number;
  /** Maximum model turns allowed before the forced move_cube phase. */
  maxToolRounds?: number;
  /**
   * Reasoning effort forwarded to the model as `reasoning.effort`.
   *
   * Defaults to "low": measured live on the Savant model, the provider default
   * effort took roughly 50-195s per move, while "low" took roughly 13s, and the
   * cube tools give the model a cheap way to check its work. "default" omits
   * the field so the provider decides; wider values let custom models choose.
   */
  reasoningEffort?: ReasoningEffort;
  /**
   * Maximum output tokens per model response. Omitted or 0 uses the provider
   * default (no cap).
   */
  maxOutputTokens?: number;
  /** Context window used for the request-size estimate (not sent to the API). */
  maxTokenWindow?: number;
  /**
   * Called exactly once with attempt 1 before the first request. Retries are
   * left to the OpenAI SDK (maxRetries), so this does not report every HTTP
   * attempt, only that the agent loop has started.
   */
  onAttempt?: (attempt: number) => void;
  /** Injectable agent runner for tests. */
  runAgent?: AgentRunnerLike;
}

const DEFAULT_MAX_TOOL_ROUNDS = 12;
/**
 * Savant reasoning is uncapped, so the timeout is the only ceiling on a
 * round. 10 minutes is long enough for a deep reasoning round on a scrambled
 * cube, and a run-1 timeout falls through to the forced-commit run instead of
 * failing the turn. The same value is the floor applied in requestLlmMove.
 */
const DEFAULT_TIMEOUT_MS = 600_000;
const MIN_TIMEOUT_MS = 600_000;
// No SDK retries on this path: a retry re-sends the whole reasoning round,
// which is how one move reached 3 × 300s in a live run. A timeout falls
// through to the forced-commit run instead. (maxRetries is pinned to 0 in
// requestLlmMove; DEFAULT_MAX_RETRIES documents the intent for readers.)
const DEFAULT_MAX_RETRIES = 0;

/**
 * Base URLs whose Responses endpoint answered 404/405 in this tab. Later
 * turns go straight to chat completions instead of probing again.
 */
const responsesUnsupportedBaseUrls = new Set<string>();

/** A positive integer output cap, or undefined for the provider default. */
function normalizeMaxOutputTokens(
  value: number | undefined,
): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return Math.floor(value);
}
/**
 * Stable prompt-cache key for Savant chat-completions requests.
 *
 * SubQ caches on the system prefix: the system prompt is identical every
 * turn while cube state and history are appended as user messages. The key
 * is sent as `prompt_cache_key` through `ModelSettings.providerData`, which
 * @openai/agents 0.23.1 spreads into the chat-completions request body.
 * Measured live: without the key cached_tokens stayed 0 on every call; with
 * it the first call already reported 3968 of 4037 prompt tokens as cached.
 */
export const PROMPT_CACHE_KEY = "cubebench-v1";
const FORCE_SUBMIT_INSTRUCTIONS =
  "You MUST call move_cube now with your chosen move(s) in Singmaster notation. That tool call is your move.";

/** Local record of the first move_cube call the model makes. */
interface SubmissionRecord {
  moves: CubeMove[] | null;
  rationale: string | null;
}

interface ToolInvocationLog {
  name: string;
  arguments: string;
  output: string;
}

function defaultCreateClient(
  apiKey: string,
  timeoutMs: number,
  maxRetries: number,
  baseUrl: string = SUBQ_LLM_BASE_URL,
): OpenAI {
  return new OpenAI({
    apiKey,
    baseURL: normalizeBaseUrl(baseUrl),
    dangerouslyAllowBrowser: true,
    timeout: timeoutMs,
    maxRetries,
    fetch: globalThis.fetch,
  });
}

/**
 * Test seam: builds the real SDK client with the same timeout floor the
 * agent loop applies, so tests can assert the configured timeout without
 * making a network call. Exposes only the numeric timeout.
 */
export function defaultCreateClientForTest(
  timeoutMs: number,
  maxRetries: number,
  baseUrl?: string,
): { timeout: number; baseURL: string } {
  const timeout = Math.max(timeoutMs, MIN_TIMEOUT_MS);
  const client = defaultCreateClient(
    "sk-test-seam",
    timeout,
    maxRetries,
    baseUrl,
  ) as { timeout?: number; baseURL?: string };
  return {
    timeout: typeof client.timeout === "number" ? client.timeout : timeout,
    baseURL:
      typeof client.baseURL === "string"
        ? client.baseURL
        : normalizeBaseUrl(baseUrl ?? SUBQ_LLM_BASE_URL),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null) return null;
  return value as Record<string, unknown>;
}

function readStringArgument(args: unknown, key: string): string {
  const record = asRecord(args);
  const value = record?.[key];
  return typeof value === "string" ? value : "";
}

function readStringArrayArgument(args: unknown, key: string): string[] {
  const record = asRecord(args);
  const value = record?.[key];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * The JSON-schema variant the SDK's non-strict `tool()` helper accepts.
 * Strict mode is disabled: it rewrites schemas (all properties required and
 * nullable) and sends `strict: true`, while SubQ previously worked with plain
 * function schemas.
 */
type AgentsToolParameters = Extract<
  FunctionTool["parameters"],
  { additionalProperties: true }
>;

/**
 * The Agents SDK accepts a JSON schema for tool parameters, but asks for its
 * own object shape. Our tool definitions already carry the JSON schema, so this
 * only fills the fields the SDK type requires.
 */
function toAgentsParameters(
  schema: ToolParameterSchema,
): AgentsToolParameters {
  return {
    type: "object",
    properties: schema.properties as AgentsToolParameters["properties"],
    required: schema.required ?? [],
    additionalProperties: true,
  };
}

/**
 * Build the single SDK tool over one cube environment. `move_cube` applies
 * the model's one-or-many moves and returns the resulting state with the
 * % achieved. The FIRST move_cube call is recorded as the model's decision;
 * later calls in the same turn are acknowledged but ignored, so a chatty
 * model cannot change a committed choice.
 */
function createCubeTools(
  environment: CubeEnvironment,
  submission: SubmissionRecord,
  invocations: ToolInvocationLog[],
): Tool[] {
  const record = (name: string, args: unknown, output: string): string => {
    invocations.push({
      name,
      arguments: JSON.stringify(args),
      output,
    });
    return output;
  };

  return [
    tool({
      name: "move_cube",
      description: MOVE_CUBE_TOOL.function.description,
      parameters: toAgentsParameters(MOVE_CUBE_TOOL.function.parameters),
      strict: false,
      execute: (args) => {
        const moves = readStringArrayArgument(args, "moves");
        const firstValid =
          moves.length > 0 && moves.every((m) => isCubeMove(m));
        if (submission.moves === null && firstValid) {
          submission.moves = [...moves] as CubeMove[];
          const rationale = readStringArgument(args, "rationale");
          submission.rationale = rationale === "" ? null : rationale;
        }
        const outcome = environment.moveCube(moves);
        const payload = outcome.ok
          ? {
              appliedMoves: outcome.appliedMoves,
              resultingState: outcome.resultingState,
              progressPercent: outcome.progressPercent,
              solved: outcome.solved,
              recorded:
                submission.moves !== null &&
                submission.moves.join(" ") === moves.join(" "),
            }
          : { error: outcome.error };
        return record("move_cube", args, JSON.stringify(payload));
      },
    }),
  ];
}

function formatToolOutput(output: unknown): string {
  if (typeof output === "string") return output;
  const record = asRecord(output);
  if (record && typeof record.text === "string") return record.text;
  return JSON.stringify(output);
}

/**
 * Sum a numeric token count out of one or more token-detail records. The SDK
 * exposes details either as a single object or as one entry per request, and
 * providers name the cached count in camelCase or snake_case.
 */
function readTokenDetail(details: unknown, keys: string[]): number {
  if (Array.isArray(details)) {
    return details.reduce(
      (sum, entry) => sum + readTokenDetail(entry, keys),
      0,
    );
  }
  const record = asRecord(details);
  if (!record) return 0;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return 0;
}

/**
 * Cached input tokens reported for one run. The SDK normalizes provider
 * usage into `inputTokensDetails`; depending on the transport that is either
 * a Responses-style object with `cachedTokens` or an array of chat-completions
 * detail records with `cached_tokens`. Raw provider responses are consulted
 * only when the normalized usage carries no cached count.
 */
function readCachedInputTokens(usage: unknown, rawResponses: unknown): number {
  const usageRecord = asRecord(usage);
  const normalized = usageRecord
    ? readTokenDetail(usageRecord.inputTokensDetails, [
        "cachedTokens",
        "cached_tokens",
      ])
    : 0;
  if (normalized > 0) return normalized;
  if (!Array.isArray(rawResponses)) return 0;
  let total = 0;
  for (const rawResponse of rawResponses) {
    const rawUsage = asRecord(asRecord(rawResponse)?.usage);
    if (!rawUsage) continue;
    total += readTokenDetail(rawUsage.inputTokensDetails, [
      "cachedTokens",
      "cached_tokens",
    ]);
    total += readTokenDetail(rawUsage.prompt_tokens_details, [
      "cached_tokens",
      "cachedTokens",
    ]);
    total += readTokenDetail(rawUsage.promptTokensDetails, [
      "cachedTokens",
      "cached_tokens",
    ]);
  }
  return total;
}

/** Adapt an Agents SDK result to the small shape requestLlmMove consumes. */
function toAgentRunLike(result: RunResult<any, any>): AgentRunLike {
  const toolCalls: AgentToolCallLog[] = [];
  for (const item of result.output) {
    if (item.type === "function_call") {
      toolCalls.push({ name: item.name, arguments: item.arguments });
    } else if (item.type === "function_call_result") {
      const output = formatToolOutput(item.output);
      for (let index = toolCalls.length - 1; index >= 0; index -= 1) {
        const call = toolCalls[index]!;
        if (call.name === item.name && call.output === undefined) {
          call.output = output;
          break;
        }
      }
    }
  }

  const usage = result.runContext.usage;
  return {
    toolCalls,
    usage: {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      requests: usage.requests,
      cachedInputTokens: readCachedInputTokens(usage, result.rawResponses),
    },
    outputItems: result.output,
    responseId: result.lastResponseId,
    finalOutput:
      typeof result.finalOutput === "string" ? result.finalOutput : undefined,
    raw: {
      lastResponseId: result.lastResponseId,
      finalOutput: result.finalOutput ?? null,
    },
  };
}

function createDefaultAgentRunner(): AgentRunnerLike {
  // The app never exports traces to OpenAI; disabling avoids a noisy failed
  // exporter on every run.
  setTracingDisabled(true);
  return async ({ agent, input, maxTurns, signal }) => {
    const result = await run(agent, input, { signal, maxTurns });
    return toAgentRunLike(result);
  };
}

async function resolveDefaultModel(deps: {
  apiKey: string;
  timeoutMs: number;
  maxRetries: number;
  baseUrl?: string;
  model?: string;
}): Promise<Model> {
  const client = defaultCreateClient(
    deps.apiKey,
    deps.timeoutMs,
    deps.maxRetries,
    deps.baseUrl,
  );
  const provider = new OpenAIProvider({
    openAIClient: client,
    useResponses: false,
  });
  // getModel returns a Promise in this SDK version; await also accepts a
  // synchronous Model from providers that return one directly.
  return await provider.getModel(deps.model?.trim() || SUBQ_LLM_MODEL);
}

function buildAgent(params: {
  name: string;
  instructions: string;
  model: string | Model;
  tools: Tool[];
  reasoningEffort: ReasoningEffort;
  maxOutputTokens?: number;
  promptCacheKey?: string;
}): Agent {
  return new Agent({
    name: params.name,
    instructions: params.instructions,
    model: params.model,
    tools: params.tools,
    modelSettings: {
      // "default" leaves reasoning out so the provider applies its own default.
      ...(params.reasoningEffort !== "default"
        ? { reasoning: { effort: params.reasoningEffort } }
        : {}),
      ...(params.maxOutputTokens
        ? { maxTokens: params.maxOutputTokens }
        : {}),
      // @openai/agents 0.23.1 spreads providerData into the chat-completions
      // request body, so this becomes prompt_cache_key in the POST payload.
      // Only sent when a cache key is configured (SubQ by default).
      ...(params.promptCacheKey
        ? { providerData: { prompt_cache_key: params.promptCacheKey } }
        : {}),
    },
    // End the run as soon as move_cube is recorded instead of letting the
    // model keep calling tools after it has committed its move(s).
    toolUseBehavior: { stopAtToolNames: ["move_cube"] },
  });
}

function throwIfAborted(signal?: AbortSignal, label = "SubQ"): void {
  if (signal?.aborted) {
    throw new SubQError({
      kind: "aborted",
      message: `The ${label} request was aborted.`,
    });
  }
}

function isMaxTurnsExceeded(error: unknown): boolean {
  if (error instanceof MaxTurnsExceededError) return true;
  return error instanceof Error && error.name === "MaxTurnsExceededError";
}

function isTimeoutError(error: unknown): boolean {
  const shape = (
    typeof error === "object" && error !== null ? error : {}
  ) as Record<string, unknown>;
  const name =
    typeof shape.name === "string"
      ? shape.name
      : error instanceof Error
        ? error.name
        : "";
  const message =
    typeof shape.message === "string"
      ? shape.message
      : error instanceof Error
        ? error.message
        : String(error);
  return (
    name === "TimeoutError" ||
    name === "ModelTimeoutError" ||
    name === "APIConnectionTimeoutError" ||
    /timeout|timed out/i.test(name) ||
    /timeout|timed out/i.test(message)
  );
}

/**
 * Map an SDK/OpenAI error object onto the provider-neutral SubQError kinds.
 * When the caller's signal was aborted the error is reported as `aborted`
 * (the runner treats that as a cancellation), otherwise abort/timeout-shaped
 * errors become `timeout`.
 */
function subQErrorFromSdkError(
  error: unknown,
  signal?: AbortSignal,
  label = "SubQ",
): SubQError {
  if (error instanceof SubQError) return error;

  const shape = (
    typeof error === "object" && error !== null ? error : {}
  ) as Record<string, unknown>;
  const status = typeof shape.status === "number" ? shape.status : null;
  const name =
    typeof shape.name === "string"
      ? shape.name
      : error instanceof Error
        ? error.name
        : "";
  const message =
    typeof shape.message === "string"
      ? shape.message
      : error instanceof Error
        ? error.message
        : String(error);

  if (status !== null) {
    if (status === 401 || status === 403) {
      return new SubQError({
        kind: "auth",
        status,
        message: `${label} authentication failed (${status}): ${message}`,
        cause: error,
      });
    }
    if (status === 402) {
      return new SubQError({
        kind: "credits",
        status,
        message: `${label} reports insufficient credits (402): ${message}`,
        cause: error,
      });
    }
    if (status === 429) {
      return new SubQError({
        kind: "rate_limit",
        status,
        message: `${label} rate limit reached (429): ${message}`,
        retryable: true,
        cause: error,
      });
    }
    if (status >= 500) {
      return new SubQError({
        kind: "server",
        status,
        message: `${label} server error (${status}): ${message}`,
        retryable: true,
        cause: error,
      });
    }
    if (status === 400 || status === 404 || status === 422) {
      return new SubQError({
        kind: "validation",
        status,
        message: `${label} rejected the request (${status}): ${message}`,
        cause: error,
      });
    }
    return new SubQError({
      kind: "unknown",
      status,
      message: `${label} request failed (${status}): ${message}`,
      cause: error,
    });
  }

  if (signal?.aborted || name === "AbortError") {
    return new SubQError({
      kind: "aborted",
      message: `${label} request was aborted: ${message}`,
      cause: error,
    });
  }
  const timeoutLike =
    name === "TimeoutError" ||
    name === "ModelTimeoutError" ||
    /timeout|timed out/i.test(name) ||
    /timeout|timed out/i.test(message);
  if (timeoutLike) {
    return new SubQError({
      kind: "timeout",
      message: `${label} did not respond in time: ${message}`,
      cause: error,
    });
  }
  if (
    name === "APIConnectionError" ||
    /connection|network|fetch failed/i.test(message)
  ) {
    return new SubQError({
      kind: "network",
      message: `${label} network request failed: ${message}`,
      cause: error,
    });
  }
  return new SubQError({
    kind: "unknown",
    message: `${label} request failed: ${message}`,
    cause: error,
  });
}

/** Summarize prior tool output for the forced-submit run's fallback input. */
function buildForcedInput(
  originalInput: string,
  runs: AgentRunLike[],
  invocations: ToolInvocationLog[],
): string {
  const calls =
    invocations.length > 0
      ? invocations
      : runs.flatMap((entry) =>
          entry.toolCalls.map((call) => ({
            name: call.name,
            arguments: call.arguments,
            output: call.output ?? "(no output)",
          })),
        );
  if (calls.length === 0) {
    return `${originalInput}\n\n${FORCE_SUBMIT_INSTRUCTIONS}`;
  }
  const lines = calls.map(
    (call) => `- ${call.name}(${call.arguments}) -> ${call.output}`,
  );
  return `${originalInput}\n\nTOOL RESULTS SO FAR:\n${lines.join("\n")}\n${FORCE_SUBMIT_INSTRUCTIONS}`;
}

function forcedInputFromContinuation(
  continuation: AgentInputItem[] | null,
  originalInput: string,
  runs: AgentRunLike[],
  invocations: ToolInvocationLog[],
): string | AgentInputItem[] {
  if (continuation && continuation.length > 0) {
    return [
      ...continuation,
      { role: "user", content: FORCE_SUBMIT_INSTRUCTIONS },
    ];
  }
  return buildForcedInput(originalInput, runs, invocations);
}

/**
 * Drive SubQ Savant as an agent through the OpenAI Agents SDK with a SINGLE
 * tool, move_cube: the model passes one or many moves (Singmaster notation),
 * the tool applies exactly those moves and returns the new state with the
 * % achieved. There is no prose parsing and no fallback move.
 *
 * Commit is obtained in at most two runs. Run 1 offers move_cube (the only
 * tool) for half the turn budget. If the model has not called it, run 2
 * repeats the move_cube instruction with the remaining budget, continuing
 * the previous conversation items when available (otherwise replaying the
 * tool results as text). Each agent also stops right after move_cube via
 * `toolUseBehavior`, so the first call ends its run.
 *
 * Continuation uses the SDK's `result.output` rather than `newItems`: `output`
 * is exactly the model-input view, while `newItems` also carries agent
 * bookkeeping that is not valid model input.
 */
export async function requestLlmMove(
  options: RequestLlmMoveOptions,
): Promise<SubQDecisionResult> {
  const { apiKey, signal } = options;
  const providerLabel = options.providerLabel?.trim() || "SubQ";
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? SUBQ_LLM_BASE_URL);
  const modelId = options.model?.trim() || SUBQ_LLM_MODEL;
  // Prompt caching is a SubQ behaviour here: only send the cache key to
  // SubQ-hosted endpoints unless the caller explicitly overrides it.
  const promptCacheKey =
    options.promptCacheKey !== undefined
      ? options.promptCacheKey === false
        ? undefined
        : options.promptCacheKey
      : /subq\.ai/i.test(baseUrl)
        ? PROMPT_CACHE_KEY
        : undefined;
  // Floor of 10 minutes: reasoning is uncapped, so the timeout is the only
  // ceiling on a round. A run-1 timeout falls through to the forced-commit
  // run instead of failing the turn. Retries stay off for the same reason.
  const timeoutMs = Math.max(
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    MIN_TIMEOUT_MS,
  );
  const maxRetries = DEFAULT_MAX_RETRIES;
  const maxToolRounds = Math.max(
    1,
    options.maxToolRounds ?? DEFAULT_MAX_TOOL_ROUNDS,
  );
  const reasoningEffort = options.reasoningEffort ?? DEFAULT_REASONING_EFFORT;
  const maxOutputTokens = normalizeMaxOutputTokens(options.maxOutputTokens);

  throwIfAborted(signal, providerLabel);

  let attemptReported = false;
  // Both providers (SubQ Savant and Meta Muse Ember) use the direct,
  // streaming Responses API below: stateful `previous_response_id`
  // continuity replays reasoning server-side, and SSE events give real
  // TTFT/reasoning timings plus raw reasoning/cached token usage. This
  // removes the Agents SDK's extra chat-completions round-trips from the
  // hot path. An injected `runAgent` (legacy tests) stays on the old seam.
  // If an OpenAI-compatible endpoint has no Responses API, fall through to
  // the Agents SDK chat-completions transport instead of failing the run.
  if (!options.runAgent) {
    options.onAttempt?.(1);
    attemptReported = true;
    if (!responsesUnsupportedBaseUrls.has(baseUrl)) {
      try {
        return await requestSubqResponsesMoveInternal({
          options,
          apiKey,
          baseUrl,
          modelId,
          providerLabel,
          promptCacheKey,
          timeoutMs,
          reasoningEffort,
          maxOutputTokens,
          maxToolRounds,
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        const responsesUnsupported =
          error instanceof SubQError &&
          (error.status === 404 || error.status === 405);
        if (!responsesUnsupported) throw error;
        responsesUnsupportedBaseUrls.add(baseUrl);
      }
    }
  }

  let runAgent = options.runAgent;
  let model: string | Model = modelId;
  if (!runAgent) {
    model = await resolveDefaultModel({
      apiKey,
      timeoutMs,
      maxRetries,
      baseUrl,
      model: modelId,
    });
    runAgent = createDefaultAgentRunner();
  }

  if (!attemptReported) options.onAttempt?.(1);

  const startedAt = performance.now();
  const submission: SubmissionRecord = { moves: null, rationale: null };
  const invocations: ToolInvocationLog[] = [];
  const tools = createCubeTools(options.environment, submission, invocations);
  const runs: AgentRunLike[] = [];
  let attemptedRuns = 0;

  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens = 0;
  let usageRequests = 0;
  const addRun = (entry: AgentRunLike): void => {
    runs.push(entry);
    inputTokens += entry.usage?.inputTokens ?? 0;
    outputTokens += entry.usage?.outputTokens ?? 0;
    cachedInputTokens += entry.usage?.cachedInputTokens ?? 0;
    usageRequests += entry.usage?.requests ?? 0;
  };

  const explorationTurns = Math.max(1, Math.ceil(maxToolRounds / 2));
  const commitTurns = Math.max(1, maxToolRounds - explorationTurns);

  // Run 1: free exploration with every tool.
  const explorationAgent = buildAgent({
    name: "subq-savant-cube-solver",
    instructions: options.system,
    model,
    tools,
    reasoningEffort,
    maxOutputTokens,
    promptCacheKey,
  });
  let continuation: AgentInputItem[] | null = null;
  attemptedRuns += 1;
  try {
    const result = await runAgent({
      agent: explorationAgent,
      input: options.input,
      maxTurns: explorationTurns,
      signal,
    });
    addRun(result);
    continuation =
      result.outputItems && result.outputItems.length > 0
        ? [...result.outputItems]
        : null;
  } catch (error) {
    if (!isMaxTurnsExceeded(error) && !isTimeoutError(error)) {
      throw subQErrorFromSdkError(error, signal, providerLabel);
    }
    // Timeout or turn-limit in run 1: fall through to the forced-commit run
    // so the user still gets a move this turn instead of a dead session.
  }

  // Run 2: forced commit when run 1 did not call move_cube.
  if (submission.moves === null) {
    throwIfAborted(signal, providerLabel);
    const forcedTools = tools.filter(
      (candidate) => candidate.name === "move_cube",
    );
    const commitAgent = buildAgent({
      name: "subq-savant-cube-solver-commit",
      instructions: `${options.system}\n\n${FORCE_SUBMIT_INSTRUCTIONS}`,
      model,
      tools: forcedTools,
      reasoningEffort,
      maxOutputTokens,
      promptCacheKey,
    });
    const commitInput = forcedInputFromContinuation(
      continuation,
      options.input,
      runs,
      invocations,
    );
    attemptedRuns += 1;
    try {
      const result = await runAgent({
        agent: commitAgent,
        input: commitInput,
        maxTurns: commitTurns,
        signal,
      });
      addRun(result);
    } catch (error) {
      if (!isMaxTurnsExceeded(error)) {
        throw subQErrorFromSdkError(error, signal, providerLabel);
      }
    }
  }

  if (submission.moves === null) {
    throw new SubQError({
      kind: "invalid_choice",
      message: `Tool budget exhausted after ${maxToolRounds} rounds without a move_cube call.`,
    });
  }

  const firstMove = submission.moves[0]!;
  const firstAction = getActionByMove(firstMove);
  const outcome = options.environment.moveCube(submission.moves);
  const progressPercent = outcome.ok
    ? outcome.progressPercent
    : stickerMatch(options.environment.getCurrentState());

  const lastRun = runs[runs.length - 1];
  const responseId = runs
    .map((entry) => entry.responseId)
    .filter((id): id is string => typeof id === "string" && id !== "")
    .at(-1);
  const httpAttempts = Math.max(usageRequests, attemptedRuns);

  return {
    requestId: responseId ?? newId(),
    model: modelId,
    selectedActionId: firstAction.id,
    selectedMove: firstAction.move,
    moves: [...submission.moves],
    progressPercent,
    selectedProbability: null,
    confidence: null,
    probabilities: null,
    inputTokens,
    outputTokens,
    latencyMs: performance.now() - startedAt,
    transmittedRequest: JSON.stringify({
      system: options.system,
      input: options.input,
      tools: tools.map((candidate) => candidate.name),
      reasoningEffort,
      maxOutputTokens: maxOutputTokens ?? null,
      maxTokenWindow: options.maxTokenWindow ?? null,
      provider: providerLabel,
      baseUrl,
      model: modelId,
    }),
    responseJson: JSON.stringify({
      runs: runs.map((entry) => ({
        responseId: entry.responseId ?? null,
        toolCalls: entry.toolCalls.map((call) => ({
          name: call.name,
          arguments: call.arguments,
          output: call.output ?? null,
        })),
        finalOutput: entry.finalOutput ?? null,
        usage: entry.usage ?? null,
      })),
      submittedMoves: submission.moves,
      submittedRationale: submission.rationale,
      cachedInputTokens,
      // The Agents SDK normalizes usage away; reasoning splits are only
      // available on the direct Responses path. Keep the field explicit.
      telemetry: {
        reasoningTokens: null,
        visibleTokens: null,
        cachedInputTokens,
        finishReason: null,
        responseId: responseId ?? null,
      },
    }),
    response: (lastRun?.raw ?? null) as SubQResponse,
    httpAttempts,
  };
}

/** Result of the minimal LLM connection probe used by the API key dialog. */
export interface LlmConnectionTestResult {
  model: string;
  latencyMs: number;
  choice: string;
  inputTokens: number;
}

/**
 * Minimal real chat-completions call against an OpenAI-compatible endpoint.
 * Used for the Meta (and any non-SubQ) provider slot: it verifies the key,
 * base URL, model id and browser reachability with one tiny request. Errors
 * are mapped through the same provider-aware mapper as solver runs.
 */
export async function testLlmConnection(params: {
  apiKey: string;
  baseUrl: string;
  model: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  providerLabel?: string;
}): Promise<LlmConnectionTestResult> {
  const label = params.providerLabel?.trim() || "LLM provider";
  const model = params.model.trim();
  const baseUrl = normalizeBaseUrl(params.baseUrl);
  if (!params.apiKey.trim()) {
    throw new SubQError({
      kind: "auth",
      message: `${label} authentication failed: no API key provided.`,
    });
  }
  if (!model) {
    throw new SubQError({
      kind: "validation",
      message: `${label} rejected the request: no model id provided.`,
    });
  }
  const client = defaultCreateClient(
    params.apiKey,
    params.timeoutMs ?? 30_000,
    0,
    baseUrl,
  );
  const startedAt = performance.now();
  try {
    const completion = await client.chat.completions.create(
      {
        model,
        messages: [
          { role: "user", content: "Reply with exactly: ok" },
        ],
        max_tokens: 8,
      },
      { signal: params.signal },
    );
    const choice = completion.choices?.[0]?.message?.content?.trim() ?? "";
    return {
      model: completion.model ?? model,
      latencyMs: performance.now() - startedAt,
      choice: choice.length > 0 ? choice : "(empty response)",
      inputTokens: completion.usage?.prompt_tokens ?? 0,
    };
  } catch (error) {
    throw subQErrorFromSdkError(error, params.signal, label);
  }
}

/** Flattened Responses-API function tool (SubQ shape, not Chat Completions). */
function toResponsesTool(): Record<string, unknown> {
  const fn = MOVE_CUBE_TOOL.function;
  return {
    type: "function",
    name: fn.name,
    description: fn.description,
    parameters: {
      type: "object",
      properties: fn.parameters.properties,
      required: fn.parameters.required ?? [],
      additionalProperties: true,
    },
    strict: false,
  };
}

interface SubqStreamTimings {
  ttftMs: number | null;
  firstReasoningMs: number | null;
  firstToolCallMs: number | null;
}

interface SubqTurnOutcome {
  response: Record<string, unknown> | null;
  usage: Record<string, unknown> | null;
  functionCalls: Array<{ callId: string; name: string; arguments: string; status?: string }>;
  timings: SubqStreamTimings;
  finishReason: string | null;
  httpAttempts: number;
}

/** Read a Responses usage object defensively (snake_case wire shape). */
function readResponsesUsage(usage: unknown): {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number | null;
  cachedTokens: number;
  totalTokens: number | null;
} {
  const record = asRecord(usage);
  const num = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  const inputTokens = num(record?.input_tokens) || num((record as Record<string, unknown> | null)?.prompt_tokens);
  const outputTokens = num(record?.output_tokens) || num((record as Record<string, unknown> | null)?.completion_tokens);
  const reasoningTokens =
    typeof asRecord(record?.output_tokens_details)?.reasoning_tokens === "number"
      ? (asRecord(record?.output_tokens_details)?.reasoning_tokens as number)
      : typeof asRecord(record?.completion_tokens_details)?.reasoning_tokens === "number"
        ? (asRecord(record?.completion_tokens_details)?.reasoning_tokens as number)
        : null;
  const cachedTokens =
    readTokenDetail(record?.input_tokens_details, ["cached_tokens", "cachedTokens"]) ||
    readTokenDetail(record?.prompt_tokens_details, ["cached_tokens", "cachedTokens"]);
  const totalTokens =
    typeof record?.total_tokens === "number" ? (record.total_tokens as number) : null;
  return { inputTokens, outputTokens, reasoningTokens, cachedTokens, totalTokens };
}

/**
 * One streaming Responses turn against SubQ. Records TTFT, first-reasoning
 * and first-tool-call timings from SSE events, and returns the completed
 * response object (with raw `usage`) plus any function calls.
 */
async function streamSubqTurn(params: {
  client: OpenAI;
  model: string;
  instructions: string;
  input: unknown;
  previousResponseId?: string | null;
  promptCacheKey?: string;
  reasoningEffort: ReasoningEffort;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  startedAt: number;
}): Promise<SubqTurnOutcome> {
  const stream = await params.client.responses.create(
    {
      model: params.model,
      instructions: params.instructions,
      input: params.input as never,
      ...(params.previousResponseId ? { previous_response_id: params.previousResponseId } : {}),
      tools: [toResponsesTool()] as never,
      ...(params.reasoningEffort !== "default"
        ? { reasoning: { effort: params.reasoningEffort } }
        : {}),
      ...(params.maxOutputTokens
        ? { max_output_tokens: params.maxOutputTokens }
        : {}),
      ...(params.promptCacheKey ? { prompt_cache_key: params.promptCacheKey } : {}),
      stream: true,
    },
    { signal: params.signal },
  );

  let completed: Record<string, unknown> | null = null;
  let lastResponse: Record<string, unknown> | null = null;
  let ttftMs: number | null = null;
  let firstReasoningMs: number | null = null;
  let firstToolCallMs: number | null = null;
  let finishReason: string | null = null;

  const mark = (value: number | null) =>
    value === null ? performance.now() - params.startedAt : value;

  for await (const event of stream as AsyncIterable<Record<string, unknown>>) {
    const type = typeof event.type === "string" ? event.type : "";
    if (ttftMs === null) ttftMs = mark(ttftMs);
    const response = asRecord(event.response);
    if (response) lastResponse = response;

    if (
      firstReasoningMs === null &&
      (type === "response.output_item.added" || type.includes("reasoning"))
    ) {
      const item = asRecord(event.item);
      if (item?.type === "reasoning" || type.includes("reasoning")) {
        firstReasoningMs = mark(firstReasoningMs);
      }
    }
    if (
      firstToolCallMs === null &&
      (type === "response.output_item.done" || type.includes("function_call"))
    ) {
      const item = asRecord(event.item);
      if (item?.type === "function_call" || type.includes("function_call_arguments")) {
        firstToolCallMs = mark(firstToolCallMs);
      }
    }
    if (type === "response.completed" || type === "response.incomplete") {
      completed = response ?? lastResponse;
      finishReason =
        typeof response?.status === "string" ? (response.status as string) : type;
    }
    if (type === "response.failed") {
      const error = asRecord(response?.error);
      throw new SubQError({
        kind: "server",
        retryable: true,
        message: `${params.model} failed mid-stream${typeof error?.message === "string" ? `: ${error.message}` : "."}`,
      });
    }
  }

  const finalResponse = completed ?? lastResponse;
  const output = Array.isArray(finalResponse?.output) ? (finalResponse.output as unknown[]) : [];
  const functionCalls: SubqTurnOutcome["functionCalls"] = [];
  for (const rawItem of output) {
    const item = asRecord(rawItem);
    if (item?.type === "function_call") {
      functionCalls.push({
        callId: typeof item.call_id === "string" ? item.call_id : "",
        name: typeof item.name === "string" ? item.name : "",
        arguments: typeof item.arguments === "string" ? item.arguments : "",
        status: typeof item.status === "string" ? item.status : undefined,
      });
    }
  }

  return {
    response: finalResponse,
    usage: asRecord(finalResponse?.usage),
    functionCalls,
    timings: { ttftMs, firstReasoningMs, firstToolCallMs },
    finishReason,
    httpAttempts: 1,
  };
}

/** Parse a move_cube arguments string; null when malformed. */
function parseMoveCubeArguments(raw: string): { moves: string[]; rationale: string | null } | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const moves = Array.isArray(parsed.moves)
      ? parsed.moves.filter((m): m is string => typeof m === "string")
      : [];
    const rationale =
      typeof parsed.rationale === "string" && parsed.rationale.trim() !== ""
        ? parsed.rationale
        : null;
    return { moves, rationale };
  } catch {
    return null;
  }
}

/**
 * Direct streaming Responses path (SubQ Savant and Meta Muse Ember): one
 * streaming turn (plus at most one forced turn) with the single `move_cube`
 * tool, executed locally. When `previousResponseId` is set the turn is a
 * compact continuation — the provider replays the stored reasoning
 * server-side — and the new response id is returned in telemetry so the
 * caller can chain the next turn.
 */
async function requestSubqResponsesMoveInternal(params: {
  options: RequestLlmMoveOptions;
  apiKey: string;
  baseUrl: string;
  modelId: string;
  providerLabel: string;
  promptCacheKey?: string;
  timeoutMs: number;
  reasoningEffort: ReasoningEffort;
  maxOutputTokens?: number;
  maxToolRounds: number;
  turnFn?: SubqResponsesTurnFn;
}): Promise<SubQDecisionResult> {
  const { options } = params;
  const signal = options.signal;
  const startedAt = performance.now();
  const client = defaultCreateClient(params.apiKey, params.timeoutMs, 0, params.baseUrl);
  const streamTurn = params.turnFn ?? streamSubqTurn;

  const previousToolCall = options.previousToolCall ?? null;
  const chained = Boolean(
    options.previousResponseId &&
      options.compactInput &&
      previousToolCall?.callId &&
      previousToolCall.output,
  );
  const turnInput: unknown = chained
    ? [
        {
          type: "function_call_output",
          call_id: previousToolCall!.callId,
          output: previousToolCall!.output,
        },
        {
          role: "user",
          content: [
            { type: "input_text", text: options.compactInput as string },
          ],
        },
      ]
    : options.input;
  const instructions = options.system;

  let outcome: SubqTurnOutcome;
  try {
    outcome = await streamTurn({
      client,
      model: params.modelId,
      instructions,
      input: turnInput,
      previousResponseId: chained ? (options.previousResponseId as string) : null,
      promptCacheKey: params.promptCacheKey,
      reasoningEffort: params.reasoningEffort,
      maxOutputTokens: params.maxOutputTokens,
      signal,
      startedAt,
    });
  } catch (error) {
    throw subQErrorFromSdkError(error, signal, params.providerLabel);
  }

  let toolExecutionMs: number | null = null;
  let submission: { moves: CubeMove[]; rationale: string | null } | null = null;
  let toolOutput: string | null = null;
  let httpAttempts = outcome.httpAttempts;

  const executeCalls = (calls: SubqTurnOutcome["functionCalls"]): string | null => {
    const call = calls.find((c) => c.name === "move_cube" && c.status !== "incomplete");
    if (!call) return null;
    const parsed = parseMoveCubeArguments(call.arguments);
    if (!parsed) return null;
    const toolStarted = performance.now();
    const applied = options.environment.moveCube(parsed.moves);
    toolExecutionMs = performance.now() - toolStarted;
    if (applied.ok && parsed.moves.length > 0 && parsed.moves.every((m) => isCubeMove(m))) {
      submission = {
        moves: [...parsed.moves] as CubeMove[],
        rationale: parsed.rationale,
      };
    }
    return JSON.stringify(
      applied.ok
        ? {
            appliedMoves: applied.appliedMoves,
            resultingState: applied.resultingState,
            progressPercent: applied.progressPercent,
            solved: applied.solved,
            recorded: submission !== null,
          }
        : { error: applied.error },
    );
  };

  toolOutput = executeCalls(outcome.functionCalls);

  // No valid call yet: one forced turn asking for move_cube explicitly.
  // Chained off the id of the turn we just received (server-side replay
  // keeps the reasoning), falling back to a fresh full-history turn.
  if (submission === null) {
    const lastId =
      typeof outcome.response?.id === "string" ? (outcome.response.id as string) : null;
    try {
      const pendingCall = outcome.functionCalls.find(
        (call) => call.name === "move_cube" && call.status !== "incomplete" && call.callId,
      );
      const forcedInput: unknown = lastId
        ? [
            ...(pendingCall && toolOutput
              ? [
                  {
                    type: "function_call_output",
                    call_id: pendingCall.callId,
                    output: toolOutput,
                  },
                ]
              : []),
            {
              role: "user",
              content: [{ type: "input_text", text: FORCE_SUBMIT_INSTRUCTIONS }],
            },
          ]
        : `${typeof turnInput === "string" ? turnInput : options.input}\n\n${FORCE_SUBMIT_INSTRUCTIONS}`;
      const forced = await streamTurn({
        client,
        model: params.modelId,
        instructions: `${instructions}\n\n${FORCE_SUBMIT_INSTRUCTIONS}`,
        input: forcedInput,
        previousResponseId: lastId,
        promptCacheKey: params.promptCacheKey,
        reasoningEffort: params.reasoningEffort,
        maxOutputTokens: params.maxOutputTokens,
        signal,
        startedAt,
      });
      httpAttempts += forced.httpAttempts;
      const forcedOutput = executeCalls(forced.functionCalls);
      if (forcedOutput !== null) toolOutput = forcedOutput;
      outcome = {
        ...forced,
        timings: {
          ttftMs: outcome.timings.ttftMs ?? forced.timings.ttftMs,
          firstReasoningMs: outcome.timings.firstReasoningMs ?? forced.timings.firstReasoningMs,
          firstToolCallMs: forced.timings.firstToolCallMs ?? outcome.timings.firstToolCallMs,
        },
      };
    } catch (error) {
      if (!(error instanceof SubQError && error.kind === "aborted")) {
        throw subQErrorFromSdkError(error, signal, params.providerLabel);
      }
      throw error;
    }
  }

  if (submission === null) {
    throw new SubQError({
      kind: "invalid_choice",
      message: `Tool budget exhausted after ${params.maxToolRounds} rounds without a move_cube call.`,
    });
  }
  const committed = submission as { moves: CubeMove[]; rationale: string | null };

  const usage = readResponsesUsage(outcome.usage);
  const responseId =
    typeof outcome.response?.id === "string" ? (outcome.response.id as string) : null;
  const firstMove = committed.moves[0]!;
  const firstAction = getActionByMove(firstMove);
  const appliedOutcome = options.environment.moveCube(committed.moves);
  const progressPercent = appliedOutcome.ok
    ? appliedOutcome.progressPercent
    : stickerMatch(options.environment.getCurrentState());
  const latencyMs = performance.now() - startedAt;

  const telemetry: LlmLatencyTelemetry = {
    ttftMs: outcome.timings.ttftMs,
    firstReasoningMs: outcome.timings.firstReasoningMs,
    firstToolCallMs: outcome.timings.firstToolCallMs,
    toolExecutionMs,
    reasoningTokens: usage.reasoningTokens,
    visibleTokens:
      usage.reasoningTokens !== null
        ? Math.max(0, usage.outputTokens - usage.reasoningTokens)
        : null,
    cachedInputTokens: usage.cachedTokens,
    finishReason: outcome.finishReason,
    responseId,
  };

  return {
    requestId: responseId ?? newId(),
    model: params.modelId,
    selectedActionId: firstAction.id,
    selectedMove: firstAction.move,
    moves: [...committed.moves],
    progressPercent,
    selectedProbability: null,
    confidence: null,
    probabilities: null,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    latencyMs,
    transmittedRequest: JSON.stringify({
      endpoint: "responses",
      stream: true,
      system: options.system,
      input: turnInput,
      chained,
      previousResponseId: chained ? options.previousResponseId : null,
      previousToolCallId: chained ? previousToolCall!.callId : null,
      tools: ["move_cube"],
      reasoningEffort: params.reasoningEffort,
      maxOutputTokens: params.maxOutputTokens ?? null,
      maxTokenWindow: params.options.maxTokenWindow ?? null,
      provider: params.providerLabel,
      baseUrl: params.baseUrl,
      model: params.modelId,
    }),
    responseJson: JSON.stringify({
      transport: "responses-stream",
      responseId,
      functionCalls: outcome.functionCalls.map((c) => ({
        callId: c.callId,
        name: c.name,
        arguments: c.arguments,
        status: c.status ?? null,
      })),
      toolOutput,
      submittedMoves: committed.moves,
      submittedRationale: committed.rationale,
      usage: outcome.usage ?? null,
      telemetry,
      cachedInputTokens: usage.cachedTokens,
    }),
    response: (outcome.response ?? null) as unknown as SubQResponse,
    httpAttempts,
    telemetry,
  };
}

/** Injectable streaming-turn seam used by tests (same shape as streamSubqTurn). */
export type SubqResponsesTurnFn = typeof streamSubqTurn;

/**
 * Test seam: drive the direct SubQ Responses path with a fake streaming
 * turn function, so telemetry/chaining can be asserted without network.
 */
export async function requestSubqResponsesMoveForTest(params: {
  options: RequestLlmMoveOptions;
  turn: SubqResponsesTurnFn;
}): Promise<SubQDecisionResult> {
  const { options } = params;
  options.onAttempt?.(1);
  return requestSubqResponsesMoveInternal({
    options,
    apiKey: options.apiKey,
    baseUrl: normalizeBaseUrl(options.baseUrl ?? SUBQ_LLM_BASE_URL),
    modelId: options.model?.trim() || SUBQ_LLM_MODEL,
    providerLabel: options.providerLabel?.trim() || "SubQ",
    promptCacheKey:
      options.promptCacheKey !== undefined
        ? options.promptCacheKey === false
          ? undefined
          : options.promptCacheKey
        : PROMPT_CACHE_KEY,
    timeoutMs: Math.max(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS),
    reasoningEffort: options.reasoningEffort ?? DEFAULT_REASONING_EFFORT,
    maxOutputTokens: normalizeMaxOutputTokens(options.maxOutputTokens),
    maxToolRounds: Math.max(1, options.maxToolRounds ?? DEFAULT_MAX_TOOL_ROUNDS),
    turnFn: params.turn,
  });
}

/** Recover the last SubQ Responses id stored for a session step, if any. */
export function readPreviousResponseId(storedJson: string | null | undefined): string | null {
  if (!storedJson) return null;
  try {
    const parsed = JSON.parse(storedJson) as Record<string, unknown>;
    if (typeof parsed.responseId === "string" && parsed.responseId !== "") {
      return parsed.responseId;
    }
    const telemetry = asRecord(parsed.telemetry);
    return typeof telemetry?.responseId === "string" && telemetry.responseId !== ""
      ? (telemetry.responseId as string)
      : null;
  } catch {
    return null;
  }
}

export interface PreviousToolCall {
  callId: string;
  name: string;
  output: string;
}

/**
 * Recover the function-call output stored with a Responses step. The next
 * chained request must send it back as `function_call_output`; otherwise
 * strict Responses providers such as Meta reject the turn.
 */
export function readPreviousToolCall(
  storedJson: string | null | undefined,
): PreviousToolCall | null {
  if (!storedJson) return null;
  try {
    const parsed = JSON.parse(storedJson) as Record<string, unknown>;
    const calls = Array.isArray(parsed.functionCalls) ? parsed.functionCalls : [];
    const output = typeof parsed.toolOutput === "string" ? parsed.toolOutput : "";
    if (!output) return null;
    for (let index = calls.length - 1; index >= 0; index -= 1) {
      const call = asRecord(calls[index]);
      if (
        call?.name === "move_cube" &&
        call.status !== "incomplete" &&
        typeof call.callId === "string" &&
        call.callId !== ""
      ) {
        return {
          callId: call.callId,
          name: "move_cube",
          output,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}
