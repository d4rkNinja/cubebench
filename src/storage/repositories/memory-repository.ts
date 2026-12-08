import type { SolverSession } from "@/types/session";
import type {
  DecisionRecord,
  DetectedCycle,
  StateVisit,
  TransitionMemory,
} from "@/types/decision";
import type {
  CommitDecisionInput,
  SessionRepository,
  StoredRequest,
} from "./types";
import { StaleSessionError } from "./types";

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** In-memory repository used by automated runner and memory tests. */
export class MemorySessionRepository implements SessionRepository {
  private readonly sessions = new Map<string, SolverSession>();
  private readonly decisions: DecisionRecord[] = [];
  private readonly requests = new Map<string, StoredRequest>();
  private readonly visits = new Map<string, StateVisit>();
  private readonly transitions = new Map<string, TransitionMemory>();
  private readonly cycles: DetectedCycle[] = [];
  private decisionId = 1;
  private requestId = 1;
  private cycleId = 1;

  async createSession(session: SolverSession): Promise<void> {
    this.sessions.set(session.id, clone(session));
  }

  async getSession(sessionId: string): Promise<SolverSession | undefined> {
    const session = this.sessions.get(sessionId);
    return session ? clone(session) : undefined;
  }

  async listSessions(): Promise<SolverSession[]> {
    return [...this.sessions.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(clone);
  }

  async updateSession(
    session: SolverSession,
    expectedRevision: number,
  ): Promise<SolverSession> {
    const current = this.sessions.get(session.id);
    if (!current) throw new Error(`Session ${session.id} does not exist.`);
    if (current.revision !== expectedRevision) {
      throw new StaleSessionError(session.id, expectedRevision, current.revision);
    }
    const next = {
      ...clone(session),
      revision: expectedRevision + 1,
      updatedAt: Date.now(),
    };
    this.sessions.set(session.id, next);
    return clone(next);
  }

  async commitDecision(input: CommitDecisionInput): Promise<SolverSession> {
    const current = this.sessions.get(input.sessionId);
    if (!current) throw new Error(`Session ${input.sessionId} does not exist.`);
    if (current.revision !== input.expectedRevision) {
      throw new StaleSessionError(
        input.sessionId,
        input.expectedRevision,
        current.revision,
      );
    }
    const next: SolverSession = {
      ...clone(input.sessionAfter),
      revision: input.expectedRevision + 1,
      updatedAt: Date.now(),
    };
    this.decisions.push({ ...clone(input.record), id: this.decisionId++ });
    this.requests.set(`${input.sessionId}|${input.request.step}`, {
      ...clone(input.request),
      id: this.requestId++,
    });
    for (const visit of input.visits) {
      this.visits.set(`${visit.sessionId}|${visit.state}`, clone(visit));
    }
    for (const transition of input.transitions) {
      this.transitions.set(
        `${transition.sessionId}|${transition.stateBefore}|${transition.actionId}`,
        clone(transition),
      );
    }
    for (const cycle of input.cycles) {
      this.cycles.push({ ...clone(cycle), id: this.cycleId++ });
    }
    this.sessions.set(input.sessionId, next);
    return clone(next);
  }

  async getDecisions(sessionId: string): Promise<DecisionRecord[]> {
    return this.decisions
      .filter((record) => record.sessionId === sessionId)
      .sort((a, b) => a.step - b.step)
      .map(clone);
  }

  async getDecision(
    sessionId: string,
    step: number,
  ): Promise<DecisionRecord | undefined> {
    const record = this.decisions.find(
      (item) => item.sessionId === sessionId && item.step === step,
    );
    return record ? clone(record) : undefined;
  }

  async getRequest(
    sessionId: string,
    step: number,
  ): Promise<StoredRequest | undefined> {
    const request = this.requests.get(`${sessionId}|${step}`);
    return request ? clone(request) : undefined;
  }

  async getVisits(sessionId: string): Promise<StateVisit[]> {
    return [...this.visits.values()]
      .filter((visit) => visit.sessionId === sessionId)
      .map(clone);
  }

  async getTransitions(sessionId: string): Promise<TransitionMemory[]> {
    return [...this.transitions.values()]
      .filter((transition) => transition.sessionId === sessionId)
      .map(clone);
  }

  async getCycles(sessionId: string): Promise<DetectedCycle[]> {
    return this.cycles
      .filter((cycle) => cycle.sessionId === sessionId)
      .map(clone);
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
    for (let index = this.decisions.length - 1; index >= 0; index -= 1) {
      if (this.decisions[index]!.sessionId === sessionId) {
        this.decisions.splice(index, 1);
      }
    }
    for (const key of [...this.requests.keys()]) {
      if (key.startsWith(`${sessionId}|`)) this.requests.delete(key);
    }
    for (const key of [...this.visits.keys()]) {
      if (key.startsWith(`${sessionId}|`)) this.visits.delete(key);
    }
    for (const key of [...this.transitions.keys()]) {
      if (key.startsWith(`${sessionId}|`)) this.transitions.delete(key);
    }
    for (let index = this.cycles.length - 1; index >= 0; index -= 1) {
      if (this.cycles[index]!.sessionId === sessionId) {
        this.cycles.splice(index, 1);
      }
    }
  }
}
