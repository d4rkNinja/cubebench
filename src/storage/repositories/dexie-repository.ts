import type { CubeBenchDatabase } from "../database";
import { getDatabase } from "../database";
import type {
  CommitDecisionInput,
  SessionRepository,
  StoredRequest,
} from "./types";
import { StaleSessionError } from "./types";
import type { SolverSession } from "@/types/session";
import type {
  DecisionRecord,
  DetectedCycle,
  StateVisit,
  TransitionMemory,
} from "@/types/decision";

export class DexieSessionRepository implements SessionRepository {
  private readonly db: CubeBenchDatabase;

  constructor(db: CubeBenchDatabase = getDatabase()) {
    this.db = db;
  }

  async createSession(session: SolverSession): Promise<void> {
    await this.db.sessions.add(session);
  }

  async getSession(sessionId: string): Promise<SolverSession | undefined> {
    return this.db.sessions.get(sessionId);
  }

  async listSessions(): Promise<SolverSession[]> {
    return this.db.sessions.orderBy("createdAt").reverse().toArray();
  }

  async updateSession(
    session: SolverSession,
    expectedRevision: number,
  ): Promise<SolverSession> {
    return this.db.transaction("rw", this.db.sessions, async () => {
      const current = await this.db.sessions.get(session.id);
      if (!current) {
        throw new Error(`Session ${session.id} does not exist.`);
      }
      if (current.revision !== expectedRevision) {
        throw new StaleSessionError(
          session.id,
          expectedRevision,
          current.revision,
        );
      }
      const next: SolverSession = {
        ...session,
        revision: expectedRevision + 1,
        updatedAt: Date.now(),
      };
      await this.db.sessions.put(next);
      return next;
    });
  }

  async commitDecision(input: CommitDecisionInput): Promise<SolverSession> {
    return this.db.transaction(
      "rw",
      [
        this.db.sessions,
        this.db.decisions,
        this.db.requests,
        this.db.visits,
        this.db.transitions,
        this.db.cycles,
      ],
      async () => {
        const current = await this.db.sessions.get(input.sessionId);
        if (!current) {
          throw new Error(`Session ${input.sessionId} does not exist.`);
        }
        if (current.revision !== input.expectedRevision) {
          throw new StaleSessionError(
            input.sessionId,
            input.expectedRevision,
            current.revision,
          );
        }

        const next: SolverSession = {
          ...input.sessionAfter,
          revision: input.expectedRevision + 1,
          updatedAt: Date.now(),
        };

        await this.db.decisions.add({ ...input.record });
        await this.db.requests.add({ ...input.request });
        if (input.visits.length > 0) {
          await this.db.visits.bulkPut(input.visits);
        }
        if (input.transitions.length > 0) {
          await this.db.transitions.bulkPut(input.transitions);
        }
        await this.db.cycles
          .where("sessionId")
          .equals(input.sessionId)
          .delete();
        if (input.cycles.length > 0) {
          const cycles: DetectedCycle[] = input.cycles.map((cycle) => {
            const copy: DetectedCycle = { ...cycle };
            delete copy.id;
            return copy;
          });
          await this.db.cycles.bulkAdd(cycles);
        }
        await this.db.sessions.put(next);
        return next;
      },
    );
  }

  async getDecisions(sessionId: string): Promise<DecisionRecord[]> {
    return this.db.decisions
      .where("sessionId")
      .equals(sessionId)
      .sortBy("step");
  }

  async getDecision(
    sessionId: string,
    step: number,
  ): Promise<DecisionRecord | undefined> {
    return this.db.decisions
      .where("[sessionId+step]")
      .equals([sessionId, step])
      .first();
  }

  async getRequest(
    sessionId: string,
    step: number,
  ): Promise<StoredRequest | undefined> {
    return this.db.requests
      .where("[sessionId+step]")
      .equals([sessionId, step])
      .first();
  }

  async getVisits(sessionId: string): Promise<StateVisit[]> {
    return this.db.visits.where("sessionId").equals(sessionId).toArray();
  }

  async getTransitions(sessionId: string): Promise<TransitionMemory[]> {
    return this.db.transitions.where("sessionId").equals(sessionId).toArray();
  }

  async getCycles(sessionId: string): Promise<DetectedCycle[]> {
    return this.db.cycles.where("sessionId").equals(sessionId).sortBy("endStep");
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.db.transaction(
      "rw",
      [
        this.db.sessions,
        this.db.decisions,
        this.db.requests,
        this.db.visits,
        this.db.transitions,
        this.db.cycles,
      ],
      async () => {
        await this.db.sessions.delete(sessionId);
        await this.db.decisions.where("sessionId").equals(sessionId).delete();
        await this.db.requests.where("sessionId").equals(sessionId).delete();
        await this.db.visits.where("sessionId").equals(sessionId).delete();
        await this.db.transitions.where("sessionId").equals(sessionId).delete();
        await this.db.cycles.where("sessionId").equals(sessionId).delete();
      },
    );
  }
}
