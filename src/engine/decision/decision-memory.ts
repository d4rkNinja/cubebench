import {
  invertMove,
  moveFace,
  type ActionId,
  type CubeMove,
} from "@/engine/cube/cube-moves";
import type { Face } from "@/engine/cube/cube-state";
import type {
  DecisionRecord,
  DetectedCycle,
  StateVisit,
  TransitionMemory,
} from "@/types/decision";
import { detectStateCycles } from "./cycle-detector";

export interface CompactTransition {
  step: number;
  stateBefore: string;
  actionId: string;
  move: CubeMove;
  stateAfter: string;
  selectedProbability: number | null;
  confidence: number | null;
  latencyMs: number;
}

export interface CompactVisit {
  state: string;
  visitCount: number;
  firstVisitedAtStep: number;
  lastVisitedAtStep: number;
}

export interface MemoryCoverage {
  recentTransitionsIncluded: number;
  recentTransitionsTotal: number;
  visitRecordsIncluded: number;
  uniqueStatesTotal: number;
  repeatedStatesTotal: number;
  cyclesIncluded: number;
  cyclesTotal: number;
}

export interface RepetitionObservations {
  longestIdenticalActionStreak: number;
  immediateInverseCount: number;
  repeatedTransitionCount: number;
  faceActionDistribution: Record<Face, number>;
}

const RECENT_TRANSITION_LIMIT = 32;
const VISIT_HISTORY_LIMIT = 80;
const CYCLE_LIMIT = 8;

/**
 * Complete decision memory for one solving episode, rebuilt from the committed
 * decision records. SubQ does not remember previous HTTP requests, so every
 * request carries this context explicitly.
 */
export class DecisionMemory {
  readonly sessionId: string;
  readonly initialStateKey: string;
  readonly stateHistory: readonly string[];
  readonly records: readonly DecisionRecord[];
  readonly visits: ReadonlyMap<string, StateVisit>;
  readonly transitions: ReadonlyMap<string, TransitionMemory>;
  readonly cycles: readonly DetectedCycle[];
  readonly uniqueStateCount: number;
  readonly repeatedStateCount: number;
  readonly repeatedTransitionCount: number;
  readonly longestIdenticalActionStreak: number;
  readonly immediateInverseCount: number;
  readonly faceActionDistribution: Record<Face, number>;

  constructor(
    sessionId: string,
    initialStateKey: string,
    records: readonly DecisionRecord[],
  ) {
    this.sessionId = sessionId;
    this.initialStateKey = initialStateKey;
    this.records = [...records].sort((a, b) => a.step - b.step);

    const history: string[] = [initialStateKey];
    for (const record of this.records) history.push(record.stateAfter);
    this.stateHistory = history;

    const visits = new Map<string, StateVisit>();
    history.forEach((state, step) => {
      const existing = visits.get(state);
      if (existing) {
        existing.visitCount += 1;
        existing.lastVisitedAtStep = step;
      } else {
        visits.set(state, {
          sessionId,
          state,
          firstVisitedAtStep: step,
          lastVisitedAtStep: step,
          visitCount: 1,
        });
      }
    });
    this.visits = visits;
    this.uniqueStateCount = visits.size;
    this.repeatedStateCount = history.length - visits.size;

    const transitions = new Map<string, TransitionMemory>();
    for (const record of this.records) {
      const key = `${record.stateBefore}|${record.selectedActionId}`;
      const existing = transitions.get(key);
      if (existing) {
        existing.executionCount += 1;
        existing.executionSteps.push(record.step);
        existing.stateAfter = record.stateAfter;
      } else {
        transitions.set(key, {
          sessionId,
          stateBefore: record.stateBefore,
          actionId: record.selectedActionId,
          stateAfter: record.stateAfter,
          executionCount: 1,
          executionSteps: [record.step],
        });
      }
    }
    this.transitions = transitions;
    this.repeatedTransitionCount = this.records.length - transitions.size;

    const faceActionDistribution: Record<Face, number> = {
      U: 0,
      R: 0,
      F: 0,
      D: 0,
      L: 0,
      B: 0,
    };
    let streak = 0;
    let longestStreak = 0;
    let immediateInverseCount = 0;
    this.records.forEach((record, index) => {
      faceActionDistribution[moveFace(record.selectedMove)] += 1;
      if (index > 0 && record.selectedMove === this.records[index - 1]!.selectedMove) {
        streak += 1;
      } else {
        streak = 1;
      }
      longestStreak = Math.max(longestStreak, streak);
      if (
        index > 0 &&
        record.selectedMove === invertMove(this.records[index - 1]!.selectedMove)
      ) {
        immediateInverseCount += 1;
      }
    });
    this.longestIdenticalActionStreak = longestStreak;
    this.immediateInverseCount = immediateInverseCount;
    this.faceActionDistribution = faceActionDistribution;

    this.cycles = detectStateCycles(sessionId, initialStateKey, this.records);
  }

  get currentStateKey(): string {
    return this.stateHistory[this.stateHistory.length - 1]!;
  }

  get previousStateKey(): string | null {
    return this.stateHistory.length >= 2
      ? this.stateHistory[this.stateHistory.length - 2]!
      : null;
  }

  getVisitCount(state: string): number {
    return this.visits.get(state)?.visitCount ?? 0;
  }

  getLastVisit(state: string): number | null {
    const visit = this.visits.get(state);
    return visit ? visit.lastVisitedAtStep : null;
  }

  getTransitionCount(stateBefore: string, actionId: ActionId | string): number {
    return this.transitions.get(`${stateBefore}|${actionId}`)?.executionCount ?? 0;
  }

  getTransitionSteps(
    stateBefore: string,
    actionId: ActionId | string,
  ): readonly number[] {
    return this.transitions.get(`${stateBefore}|${actionId}`)?.executionSteps ?? [];
  }

  getRecentTransitions(limit = RECENT_TRANSITION_LIMIT): CompactTransition[] {
    return this.records.slice(-limit).map((record) => ({
      step: record.step,
      stateBefore: record.stateBefore,
      actionId: record.selectedActionId,
      move: record.selectedMove,
      stateAfter: record.stateAfter,
      selectedProbability: record.selectedProbability,
      confidence: record.confidence,
      latencyMs: record.latencyMs,
    }));
  }

  getRelevantCycles(limit = CYCLE_LIMIT): DetectedCycle[] {
    return this.cycles.slice(0, limit);
  }

  getCompactVisitHistory(): CompactVisit[] {
    const repeated = [...this.visits.values()]
      .filter((visit) => visit.visitCount > 1)
      .sort((a, b) => b.lastVisitedAtStep - a.lastVisitedAtStep);
    const recentUnique = [...this.visits.values()]
      .filter((visit) => visit.visitCount === 1)
      .sort((a, b) => b.lastVisitedAtStep - a.lastVisitedAtStep)
      .slice(0, Math.max(0, VISIT_HISTORY_LIMIT - Math.min(repeated.length, 48)));

    return [...repeated.slice(0, 48), ...recentUnique]
      .sort((a, b) => b.lastVisitedAtStep - a.lastVisitedAtStep)
      .slice(0, VISIT_HISTORY_LIMIT)
      .map((visit) => ({
        state: visit.state,
        visitCount: visit.visitCount,
        firstVisitedAtStep: visit.firstVisitedAtStep,
        lastVisitedAtStep: visit.lastVisitedAtStep,
      }));
  }

  getCoverage(): MemoryCoverage {
    const transitions = this.getRecentTransitions();
    const visits = this.getCompactVisitHistory();
    const cycles = this.getRelevantCycles();
    return {
      recentTransitionsIncluded: transitions.length,
      recentTransitionsTotal: this.records.length,
      visitRecordsIncluded: visits.length,
      uniqueStatesTotal: this.uniqueStateCount,
      repeatedStatesTotal: this.repeatedStateCount,
      cyclesIncluded: cycles.length,
      cyclesTotal: this.cycles.length,
    };
  }

  getObservations(): RepetitionObservations {
    return {
      longestIdenticalActionStreak: this.longestIdenticalActionStreak,
      immediateInverseCount: this.immediateInverseCount,
      repeatedTransitionCount: this.repeatedTransitionCount,
      faceActionDistribution: this.faceActionDistribution,
    };
  }

  toVisitRecords(): StateVisit[] {
    return [...this.visits.values()];
  }

  toTransitionRecords(): TransitionMemory[] {
    return [...this.transitions.values()];
  }

  toCycleRecords(): DetectedCycle[] {
    return this.cycles.map((cycle) => ({ ...cycle, id: undefined }));
  }
}
