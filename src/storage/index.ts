import { DexieSessionRepository } from "./repositories/dexie-repository";
import type { SessionRepository } from "./repositories/types";

let repository: SessionRepository | null = null;

export function getRepository(): SessionRepository {
  if (!repository) repository = new DexieSessionRepository();
  return repository;
}

export type { SessionRepository, StoredRequest } from "./repositories/types";
export { StaleSessionError } from "./repositories/types";
