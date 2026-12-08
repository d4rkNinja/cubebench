import Dexie, { type Table } from "dexie";
import type {
  DecisionRecord,
  DetectedCycle,
  StateVisit,
  TransitionMemory,
} from "@/types/decision";
import type { SolverSession } from "@/types/session";
import type { StoredRequest } from "./repositories/types";

export class CubeBenchDatabase extends Dexie {
  sessions!: Table<SolverSession, string>;
  decisions!: Table<DecisionRecord, number>;
  requests!: Table<StoredRequest, number>;
  visits!: Table<StateVisit, [string, string]>;
  transitions!: Table<TransitionMemory, [string, string, string]>;
  cycles!: Table<DetectedCycle, number>;

  constructor() {
    super("cubebench");
    this.version(1).stores({
      sessions: "id, createdAt, status, updatedAt",
      decisions: "++id, sessionId, &[sessionId+step], step",
      requests: "++id, sessionId, &[sessionId+step]",
      visits: "[sessionId+state], sessionId, lastVisitedAtStep",
      transitions: "[sessionId+stateBefore+actionId], sessionId",
      cycles: "++id, sessionId, [sessionId+startStep], endStep",
    });
  }
}

let database: CubeBenchDatabase | null = null;

export function getDatabase(): CubeBenchDatabase {
  if (!database) database = new CubeBenchDatabase();
  return database;
}
