import { z } from "astro/zod";
import type { KVAccess, LogAccess } from "emdash";

import {
	isoDateSchema,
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

/** How long a past answer may stand in for Plausible during an outage. */
export const MAX_STALE_MS = 60 * 60 * 1000;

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
	/** Told when an expired answer stands in for Plausible, with the time it was fetched. */
	readonly onStale?: (fetchedAt: number) => void;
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

/**
 * Ties an entry to the key that fetched it, so a new key is asked at once.
 * The key is random, so its SHA-256 digest tells nothing about it.
 */
async function keyDigest(apiKey: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(apiKey));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isTransient(error: unknown): boolean {
	return error instanceof StatsError && TRANSIENT_KINDS.includes(error.kind);
}

interface Slot<T> {
	readonly name: string;
	readonly request: unknown;
	readonly schema: z.ZodType<T>;
	readonly fetch: () => Promise<T>;
}

/**
 * One KV entry per slot, replaced when the request, the Plausible host or
 * the API key changes, so the store does not grow with each new day. A transient failure
 * serves the expired value of the same request, up to `MAX_STALE_MS` old,
 * rather than an error.
 */
async function cached<T>(source: CachedStats, { name, request, schema, fetch }: Slot<T>): Promise<T> {
	const key = `stats:${name}`;
	const identity = JSON.stringify({ host: source.api.host, key: await keyDigest(source.api.apiKey), request });
	const entry = await readEntry(source, key, identity, schema);
	if (entry && source.now - entry.fetchedAt < STATS_TTL_MS) return entry.value;

	try {
		const value = await fetch();
		await writeEntry(source, key, { identity, fetchedAt: source.now, value });
		return value;
	} catch (error) {
		if (entry && isTransient(error) && source.now - entry.fetchedAt < MAX_STALE_MS) {
			source.onStale?.(entry.fetchedAt);
			return entry.value;
		}
		throw error;
	}
}

export function cachedQuery(source: CachedStats, slot: string, query: StatsQuery): Promise<readonly StatsRow[]> {
	const fetch = () => queryStats(source.api, query);
	return cached(source, { name: slot, request: query, schema: rowsSchema, fetch });
}

export function cachedSiteToday(source: CachedStats, siteId: string): Promise<string> {
	const fetch = () => querySiteToday(source.api, siteId);
	return cached(source, { name: "today", request: siteId, schema: isoDateSchema, fetch });
}
