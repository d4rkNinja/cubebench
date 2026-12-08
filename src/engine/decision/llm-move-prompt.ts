import {
  ACTION_DESCRIPTIONS,
  ACTIONS,
} from "@/engine/cube/cube-moves";
import type { SolverSession } from "@/types/session";
import type { DecisionMemory } from "./decision-memory";
import {
  buildCompactSolverContext,
  buildCompactTurnInput,
  buildLlmContext,
} from "./llm-context";
import { SOLVING_GUIDE } from "./solving-guide";

export interface LlmMovePrompt {
  system: string;
  input: string;
  /**
   * Compact follow-up input for a stateful continuation turn: the server
   * replays earlier turns, so only the new facts are sent.
   */
  compactInput?: string;
  /** Number of executed moves so far; 0 means this is the first turn. */
  turnIndex: number;
}

/**
 * The LLM runs as an agent with a single tool, `move_cube`: the model passes
 * one or many moves (Singmaster notation) and the tool applies exactly those
 * moves, returning the new state with the % achieved. The prompt carries the
 * full state history with % achieved per step, so no inspection tools are
 * needed. The environment executes nothing the model did not pass.
 */
export const LLM_SYSTEM_PROMPT = `You are the decision-making controller of a standard 3x3 Rubik's Cube, acting as an agent with ONE tool: move_cube.
move_cube takes one or many moves in Singmaster notation (U, U', U2, R, R', R2, F, F', F2, D, D', D2, L, L', L2, B, B', B2) and applies them in order, then returns the resulting state and the % achieved (sticker match vs the solved cube). Calling move_cube IS your decision — those exact moves will be executed.
Your prompt already contains the full state history with the % achieved at every step; use it directly. Judge algorithms only at their completion boundary — intermediate states may look worse by design.
Choose every move yourself following the solving guide. There is no fallback: if you never call move_cube, no move is executed.`;

export function buildLlmMovePrompt(
  session: SolverSession,
  memory: DecisionMemory,
): LlmMovePrompt {
  const input = [
    buildLlmContext(session, memory),
    "",
    "LEGAL ACTIONS:",
    ...ACTIONS.map(
      (action) => `- ${action.id}: ${ACTION_DESCRIPTIONS[action.id]}`,
    ),
    "",
    SOLVING_GUIDE,
    "",
    "You have exactly ONE tool: move_cube. Pass one move or a full algorithm (e.g. [\"R\", \"U\", \"R'\", \"U'\"]) as an array of Singmaster moves. It applies them in order and returns the new state with % achieved. Call move_cube now with your chosen move(s); do not ask for more state — the STATE HISTORY above is complete.",
  ].join("\n");

  const turnIndex = memory.records.length;
  const compactInput =
    turnIndex > 0
      ? buildCompactTurnInput(
          buildCompactSolverContext(session, memory),
          Math.max(0, session.settings.budgets.maxMoves - turnIndex),
        )
      : undefined;

  return { system: LLM_SYSTEM_PROMPT, input, compactInput, turnIndex };
}
