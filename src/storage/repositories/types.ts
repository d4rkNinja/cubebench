import type {
  DecisionRecord,
  DetectedCycle,
  StateVisit,
  TransitionMemory,
} from "@/types/decision";
import type { SolverSession } from "@/types/session";

export interface StoredRequest {
  id?: number;
  sessionId: string;
  step: number;
  requestId: string;
  requestJson: string;
  responseJson: string;
  transmittedAt: number;
}

export interface CommitDecisionInput {
  sessionId: string;
  expectedRevision: number;
  sessionAfter: SolverSession;
  record: Omit<DecisionRecord, "id">;
  request: Omit<StoredRequest, "id">;
  visits: StateVisit[];
  transitions: TransitionMemory[];
  cycles: DetectedCycle[];
}

export class StaleSessionError extends Error {
  constructor(sessionId: string, expected: number, actual: number) {
    super(
      `Session ${sessionId} changed while a request was in flight (expected revision ${expected}, found ${actual}). The stale result was discarded.`,
    );
    this.name = "StaleSessionError";
  }
}

export interface SessionRepository {
  createSession(session: SolverSession): Promise<void>;
  getSession(sessionId: string): Promise<SolverSession | undefined>;
  listSessions(): Promise<SolverSession[]>;
  updateSession(
    session: SolverSession,
    expectedRevision: number,
  ): Promise<SolverSession>;
  commitDecision(input: CommitDecisionInput): Promise<SolverSession>;
  getDecisions(sessionId: string): Promise<DecisionRecord[]>;
  getDecision(
    sessionId: string,
    step: number,
  ): Promise<DecisionRecord | undefined>;
  getRequest(
    sessionId: string,
    step: number,
  ): Promise<StoredRequest | undefined>;
  getVisits(sessionId: string): Promise<StateVisit[]>;
  getTransitions(sessionId: string): Promise<TransitionMemory[]>;
  getCycles(sessionId: string): Promise<DetectedCycle[]>;
  deleteSession(sessionId: string): Promise<void>;
}
