import { z } from "astro/zod";
import type { HttpAccess, KVAccess, LogAccess } from "emdash";

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const FETCH_TIMEOUT_MS = 3000;
/** Plausible scripts weigh a few kilobytes; anything larger is not one. */
export const MAX_SCRIPT_BYTES = 64 * 1024;

const CACHE_KEY = "tracker-script";

const cachedScriptSchema = z.object({
	url: z.string(),
	code: z.string(),
	fetchedAt: z.number(),
});

type CachedScript = z.infer<typeof cachedScriptSchema>;

export interface ScriptSource {
	readonly kv: KVAccess;
	readonly http?: HttpAccess | undefined;
	readonly log: LogAccess;
	readonly now?: () => number;
}

async function readCache(kv: KVAccess, url: string): Promise<CachedScript | null> {
	const parsed = cachedScriptSchema.safeParse(await kv.get<unknown>(CACHE_KEY));
	return parsed.success && parsed.data.url === url ? parsed.data : null;
}

async function download(http: HttpAccess, url: string): Promise<string> {
	const response = await http.fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
	if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
	const type = response.headers.get("content-type") ?? "";
	if (!/javascript|ecmascript/.test(type)) throw new Error(`Unexpected content type "${type}"`);
	const code = await response.text();
	if (code.length === 0 || code.length > MAX_SCRIPT_BYTES) throw new Error(`Unexpected size ${String(code.length)}`);
	return code;
}

/**
 * Source of the tracker to embed in the page, cached in the plugin KV store.
 * A failed refresh keeps serving the stale copy; with no copy at all, returns
 * `null` and the page loads the script from the Plausible host instead.
 */
export async function trackerScript(source: ScriptSource, url: string): Promise<string | null> {
	const now = (source.now ?? Date.now)();
	const cached = await readCache(source.kv, url);
	if (cached && now - cached.fetchedAt < CACHE_TTL_MS) return cached.code;
	if (!source.http) {
		source.log.error("The network capability is missing: the tracker cannot be fetched");
		return cached?.code ?? null;
	}

	try {
		const code = await download(source.http, url);
		await source.kv.set(CACHE_KEY, { url, code, fetchedAt: now } satisfies CachedScript);
		return code;
	} catch (error) {
		source.log.warn("Could not fetch the Plausible script", {
			url,
			error: error instanceof Error ? error.message : String(error),
			fallback: cached ? "stale copy" : "external script",
		});
		return cached?.code ?? null;
	}
}
