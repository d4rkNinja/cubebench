import { cubeEngine } from "@/engine/cube/cube-engine";
import {
  ACTION_DESCRIPTIONS,
  ACTIONS,
} from "@/engine/cube/cube-moves";
import {
  FACE_ORIENTATION,
  SOLVED_FACELETS,
} from "@/engine/cube/cube-state";
import { getCubies } from "@/engine/cube/cube-validation";
import { SUBQ_MODEL } from "@/types/subq";
import type { DecisionRequest } from "@/types/decision";
import type { SolverSession } from "@/types/session";
import { buildCandidates } from "./candidate-builder";
import type { DecisionMemory } from "./decision-memory";
import { SOLVING_GUIDE } from "./solving-guide";

const SOLVED_CUBIE_STATE = getCubies(SOLVED_FACELETS);

export const DECISION_INSTRUCTIONS = `You are the decision-making controller of a standard 3x3 Rubik's Cube.

Your objective is to restore every edge and corner piece to its correct position and orientation.

You control the cube through one legal face rotation at a time.

The environment provides:
1. The current physical configuration of the cube.
2. The target solved configuration.
3. The immediate resulting configuration of every available action.
4. Your actual previous decisions and their consequences.
5. Previously visited configurations and detected cycles.

The previous actions have already been executed. They are not the original scramble sequence.

Compare the candidate resulting configurations using the positions, identities, and orientations of physical corner and edge pieces.

Consider how each action may prepare future moves that lead toward the complete solved state.

A useful setup action may temporarily disturb correctly positioned pieces. Do not rely only on immediately matching stickers.

Use your decision memory to avoid repeatedly selecting the same action from the same configuration without achieving progress.

If previous decisions produced a cycle that returned the cube to an identical configuration, consider a different continuation instead of repeating that cycle indefinitely.

Revisiting a configuration is permitted when it is part of a meaningful solving path.

Do not assume that one particular face should always be rotated.

All six faces and all eighteen legal actions are available.

A candidate whose resulting configuration equals the target configuration completes the cube. If such a candidate exists, select it.

Use a staged strategy rather than roaming randomly:
1. Cross: place four edges around one center, matching each edge with the adjacent centers.
2. First layer: insert the four corners that belong with that cross while preserving the cross.
3. Middle layer: place the four remaining edges between the first two layers.
4. Last layer: first orient the remaining pieces so the last face is one color, then position them in their correct places.

This is guidance about order, not a fixed algorithm. After a stage is complete, preserve it while working the next stage. At every stage, check the candidate outcomes for pieces that a move would displace, and prefer an action whose gains outweigh what it breaks.

${SOLVING_GUIDE}

Select exactly one action that offers the most promising continuation toward solving the entire cube.`;

const CUBIE_ORIENTATION_DEFINITION = `Corner orientation: the three faces at a corner position are ordered by the right-handed rule (a x b) . c > 0. Orientation is the cyclic offset k in {0,1,2} between the piece's home faces and the faces it currently occupies. Edge orientation: each position's two faces and each piece's two home faces are ordered by the priority U/D, then F/B, then R/L; orientation is 0 when the sticker mapping preserves that order and 1 when it reverses it. Every piece also includes an explicit home-face -> current-face sticker map.`;

/**
 * Build the one and only solving request. The original scramble sequence is
 * intentionally absent: the model only sees the initial configuration and its
 * own committed decisions.
 */
export function buildDecisionRequest(
  session: SolverSession,
  memory: DecisionMemory,
): DecisionRequest {
  const currentState = cubeEngine.deserialize(session.currentFacelets);
  const currentKey = cubeEngine.serialize(currentState);
  const candidates = buildCandidates(currentState, memory);
  const remainingMoves = Math.max(
    0,
    session.settings.budgets.maxMoves - session.executedMoves.length,
  );

  return {
    model: SUBQ_MODEL,
    state: {
      task: {
        puzzle: "Standard 3x3 Rubik's Cube",
        objective:
          "Restore every corner and edge piece to its correct position and orientation.",
        decision_rule: "Select one legal face rotation per request.",
        metric:
          "Half-turn metric. Every legal face rotation counts as one move.",
      },
      coordinate_convention: {
        face_order: ["U", "R", "F", "D", "L", "B"],
        rotation:
          "Clockwise means clockwise when viewing the rotated face directly from outside.",
        face_orientation: FACE_ORIENTATION,
        cubie_orientation: CUBIE_ORIENTATION_DEFINITION,
      },
      target_state: {
        facelets: SOLVED_FACELETS,
        cubies: SOLVED_CUBIE_STATE,
      },
      initial_configuration: {
        facelets: session.fixture.initialFacelets,
      },
      current_configuration: {
        facelets: currentKey,
        faces: cubeEngine.getFaceGrids(currentState),
        cubies: cubeEngine.getCubies(currentState),
      },
      execution_context: {
        executed_moves: session.executedMoves,
        remaining_moves: remainingMoves,
        unique_states_visited: memory.uniqueStateCount,
        repeated_state_count: memory.repeatedStateCount,
      },
      complete_state_history: {
        explanation:
          "Every configuration reached in this episode, in order. Index 0 is the initial configuration; each later entry follows one committed action. This list is not truncated.",
        states: memory.stateHistory,
      },
      decision_memory: {
        explanation:
          "This history contains actions previously selected by you and already applied to the cube. It is not the original scramble sequence.",
        coverage: memory.getCoverage(),
        recent_transitions: memory.getRecentTransitions(32),
        previous_cycles: memory.getRelevantCycles(),
        compact_visit_history: memory.getCompactVisitHistory(),
        repetition_observations: memory.getObservations(),
      },
      available_action_outcomes: candidates,
    },
    questions: {
      next_move: {
        type: "choice",
        instructions: DECISION_INSTRUCTIONS,
        criteria: Object.fromEntries(
          ACTIONS.map((action) => [action.id, ACTION_DESCRIPTIONS[action.id]]),
        ),
      },
    },
  };
}

/** Rough token estimate (4 characters per token) for UI context-budget display. */
export function estimateDecisionRequestTokens(request: DecisionRequest): number {
  return Math.ceil(JSON.stringify(request).length / 4);
}
