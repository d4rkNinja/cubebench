const localLocks = new Set<string>();

/**
 * Cross-tab exclusive lock. Uses the Web Locks API when available so two tabs
 * can never run the same cube session, with an in-process fallback for tests.
 */
export async function acquireSessionLock(
  sessionId: string,
): Promise<() => void> {
  const name = `cubebench-session-${sessionId}`;

  if (
    typeof navigator !== "undefined" &&
    "locks" in navigator &&
    navigator.locks
  ) {
    return new Promise<() => void>((resolve, reject) => {
      let releaseInner: (() => void) | null = null;
      navigator.locks
        .request(name, { mode: "exclusive", ifAvailable: true }, async (lock) => {
          if (!lock) {
            reject(
              new Error(
                "Another tab is already running this session. CubeBench allows only one active solver per session.",
              ),
            );
            return;
          }
          await new Promise<void>((resolveLock) => {
            releaseInner = resolveLock;
            resolve(() => resolveLock());
          });
        })
        .catch((error: unknown) => {
          if (releaseInner === null) reject(error);
        });
    });
  }

  if (localLocks.has(name)) {
    throw new Error(
      "Another runner already holds this session lock in this tab.",
    );
  }
  localLocks.add(name);
  return () => {
    localLocks.delete(name);
  };
}
