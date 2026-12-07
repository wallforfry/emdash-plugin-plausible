import { z } from "astro/zod";
import type { KVAccess } from "emdash";

import { queryStats, type StatsApi, type StatsQuery, type StatsRow } from "./client.js";

/** Several editors on the dashboard must stay well under Plausible's 600 requests per hour. */
export const STATS_TTL_MS = 5 * 60 * 1000;

const entrySchema = z.object({
	query: z.string(),
	fetchedAt: z.number(),
	rows: z.array(z.object({ dimensions: z.array(z.string()), metrics: z.array(z.number().nullable()) })),
});

export interface CachedStats {
	readonly kv: KVAccess;
	readonly api: StatsApi;
	readonly now: number;
}

/**
 * One KV entry per report slot (report and period), replaced when the query
 * changes, so the store does not grow with each new day. A failed refresh
 * serves the expired rows rather than an error.
 */
export async function cachedQuery(source: CachedStats, slot: string, query: StatsQuery): Promise<readonly StatsRow[]> {
	const key = `stats:${slot}`;
	const serialized = JSON.stringify(query);
	const parsed = entrySchema.safeParse(await source.kv.get<unknown>(key));
	const cached = parsed.success && parsed.data.query === serialized ? parsed.data : null;
	if (cached && source.now - cached.fetchedAt < STATS_TTL_MS) return cached.rows;

	try {
		const rows = await queryStats(source.api, query);
		await source.kv.set(key, { query: serialized, fetchedAt: source.now, rows });
		return rows;
	} catch (error) {
		if (cached) return cached.rows;
		throw error;
	}
}
