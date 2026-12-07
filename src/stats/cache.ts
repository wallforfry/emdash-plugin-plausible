import { z } from "astro/zod";
import type { KVAccess, LogAccess } from "emdash";

import { queryStats, StatsError, type StatsApi, type StatsErrorKind, type StatsQuery, type StatsRow } from "./client.js";

/** Several editors on the dashboard must stay well under Plausible's 600 requests per hour. */
export const STATS_TTL_MS = 5 * 60 * 1000;

const entrySchema = z.object({
	query: z.string(),
	fetchedAt: z.number(),
	rows: z.array(z.object({ dimensions: z.array(z.string()), metrics: z.array(z.number().nullable()) })),
});

type Entry = z.infer<typeof entrySchema>;

/** Failures a later retry may clear. A refused key, an unknown site or a bad query must reach the editor. */
const TRANSIENT_KINDS: readonly StatsErrorKind[] = ["unavailable", "rate_limited"];

export interface CachedStats {
	readonly kv: KVAccess;
	readonly log: LogAccess;
	readonly api: StatsApi;
	readonly now: number;
}

async function readEntry(source: CachedStats, key: string, identity: string): Promise<Entry | null> {
	try {
		const parsed = entrySchema.safeParse(await source.kv.get<unknown>(key));
		return parsed.success && parsed.data.query === identity ? parsed.data : null;
	} catch (error) {
		source.log.warn("Could not read the cached Plausible stats", { key, error: String(error) });
		return null;
	}
}

async function writeEntry(source: CachedStats, key: string, entry: Entry): Promise<void> {
	try {
		await source.kv.set(key, entry);
	} catch (error) {
		source.log.warn("Could not cache the Plausible stats", { key, error: String(error) });
	}
}

function isTransient(error: unknown): boolean {
	return error instanceof StatsError && TRANSIENT_KINDS.includes(error.kind);
}

/**
 * One KV entry per report slot (report and period), replaced when the query
 * or the Plausible host changes, so the store does not grow with each new day.
 * A transient failure serves the expired rows of the same query rather than an
 * error; the query holds the date range, so those rows are from the same day.
 */
export async function cachedQuery(source: CachedStats, slot: string, query: StatsQuery): Promise<readonly StatsRow[]> {
	const key = `stats:${slot}`;
	const identity = JSON.stringify({ host: source.api.host, query });
	const cached = await readEntry(source, key, identity);
	if (cached && source.now - cached.fetchedAt < STATS_TTL_MS) return cached.rows;

	try {
		const rows = await queryStats(source.api, query);
		await writeEntry(source, key, { query: identity, fetchedAt: source.now, rows: [...rows] });
		return rows;
	} catch (error) {
		if (cached && isTransient(error)) return cached.rows;
		throw error;
	}
}
