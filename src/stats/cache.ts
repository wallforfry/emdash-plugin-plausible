import { z } from "astro/zod";
import type { KVAccess, LogAccess } from "emdash";

import {
	querySiteToday,
	queryStats,
	rowsSchema,
	StatsError,
	type StatsApi,
	type StatsErrorKind,
	type StatsQuery,
	type StatsRow,
} from "./client.js";

/** Several editors on the dashboard must stay well under Plausible's 600 requests per hour. */
export const STATS_TTL_MS = 5 * 60 * 1000;

const entrySchema = z.object({ identity: z.string(), fetchedAt: z.number(), value: z.unknown() });

interface Entry<T> {
	readonly fetchedAt: number;
	readonly value: T;
}

/** Failures a later retry may clear. A refused key, an unknown site or a bad query must reach the editor. */
const TRANSIENT_KINDS: readonly StatsErrorKind[] = ["unavailable", "rate_limited"];

export interface CachedStats {
	readonly kv: KVAccess;
	readonly log: LogAccess;
	readonly api: StatsApi;
	readonly now: number;
}

async function readEntry<T>(source: CachedStats, key: string, identity: string, schema: z.ZodType<T>): Promise<Entry<T> | null> {
	try {
		const entry = entrySchema.safeParse(await source.kv.get<unknown>(key));
		if (!entry.success || entry.data.identity !== identity) return null;
		const value = schema.safeParse(entry.data.value);
		return value.success ? { fetchedAt: entry.data.fetchedAt, value: value.data } : null;
	} catch (error) {
		source.log.warn("Could not read the cached Plausible stats", { key, error: String(error) });
		return null;
	}
}

async function writeEntry(source: CachedStats, key: string, entry: z.infer<typeof entrySchema>): Promise<void> {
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
 * One KV entry per slot, replaced when the request or the Plausible host
 * changes, so the store does not grow with each new day. A transient failure
 * serves the expired value of the same request rather than an error.
 */
async function cached<T>(source: CachedStats, slot: string, request: unknown, schema: z.ZodType<T>, fetch: () => Promise<T>): Promise<T> {
	const key = `stats:${slot}`;
	const identity = JSON.stringify({ host: source.api.host, request });
	const entry = await readEntry(source, key, identity, schema);
	if (entry && source.now - entry.fetchedAt < STATS_TTL_MS) return entry.value;

	try {
		const value = await fetch();
		await writeEntry(source, key, { identity, fetchedAt: source.now, value });
		return value;
	} catch (error) {
		if (entry && isTransient(error)) return entry.value;
		throw error;
	}
}

/** The query holds its date range, so expired rows served over a failure are from the same day. */
export function cachedQuery(source: CachedStats, slot: string, query: StatsQuery): Promise<readonly StatsRow[]> {
	return cached(source, slot, query, rowsSchema, () => queryStats(source.api, query));
}

export function cachedSiteToday(source: CachedStats, siteId: string): Promise<string> {
	return cached(source, "today", siteId, z.string(), () => querySiteToday(source.api, siteId));
}
