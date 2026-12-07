import type { KVAccess, LogAccess } from "emdash";

/** Script cache written by 0.1.0, which no later version reads. */
export const LEGACY_CACHE_KEY = "tracker-script";

export interface CleanupContext {
	readonly kv: KVAccess;
	readonly log: LogAccess;
}

/**
 * Deletes the 0.1.0 script cache, at most once per plugin instance: EmDash runs
 * no hook when a plugin is upgraded, so the first page render does it. A failed
 * delete is retried on the next render.
 */
export function legacyCacheCleanup(): (context: CleanupContext) => Promise<void> {
	let done: Promise<void> | null = null;
	return (context) => {
		done ??= context.kv.delete(LEGACY_CACHE_KEY).then(
			() => undefined,
			(error: unknown) => {
				done = null;
				context.log.warn("Could not delete the 0.1.0 script cache", {
					error: error instanceof Error ? error.message : String(error),
				});
			},
		);
		return done;
	};
}
