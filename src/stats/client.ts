import { z } from "astro/zod";
import type { HttpAccess } from "emdash";

import type { DateRange } from "./period.js";

export const QUERY_TIMEOUT_MS = 8000;

export type Metric = "visitors" | "visits" | "pageviews" | "bounce_rate" | "visit_duration";
export type Dimension = "time:day" | "time:month" | "event:page" | "visit:source" | "visit:country_name";

export interface StatsQuery {
	readonly site_id: string;
	readonly date_range: DateRange;
	readonly metrics: readonly Metric[];
	readonly dimensions?: readonly Dimension[];
	readonly order_by?: readonly (readonly [Metric | Dimension, "asc" | "desc"])[];
	readonly pagination?: { readonly limit: number };
}

const rowSchema = z.object({
	dimensions: z.array(z.string()),
	metrics: z.array(z.number().nullable()),
});

export type StatsRow = z.infer<typeof rowSchema>;

export const rowsSchema = z.array(rowSchema);

const responseSchema = z.object({ results: rowsSchema });

/** Plausible echoes the query with its date range resolved in the site's time zone. */
const resolvedDaySchema = z.object({
	query: z.object({ date_range: z.tuple([z.string().regex(/^\d{4}-\d{2}-\d{2}T/), z.string()]) }),
});

export type StatsErrorKind = "unauthorized" | "not_found" | "rate_limited" | "rejected" | "unavailable" | "blocked_host";

export class StatsError extends Error {
	constructor(
		readonly kind: StatsErrorKind,
		message: string,
	) {
		super(message);
		this.name = "StatsError";
	}
}

function kindOf(status: number): StatsErrorKind {
	if (status === 401 || status === 403) return "unauthorized";
	if (status === 404) return "not_found";
	if (status === 429) return "rate_limited";
	if (status >= 500) return "unavailable";
	return "rejected";
}

/** EmDash wraps the SSRF guard's refusal of a local or private host; its cause keeps the code. */
const ssrfRefusalSchema = z.object({ cause: z.object({ code: z.literal("SSRF_BLOCKED"), message: z.string() }) });

/**
 * The SSRF guard also reports a failed DNS lookup as `SSRF_BLOCKED`
 * (emdash 1.7.1, `security/ssrf.ts`); only its message tells a resolver
 * outage or an unknown name, which a retry may clear, from a refused address.
 */
const RESOLUTION_FAILURE = /^(Could not resolve hostname|Hostname resolved to no addresses)/;

function fetchFailureKind(error: unknown): StatsErrorKind {
	const refusal = ssrfRefusalSchema.safeParse(error);
	if (!refusal.success || RESOLUTION_FAILURE.test(refusal.data.cause.message)) return "unavailable";
	return "blocked_host";
}

async function errorDetail(response: Response): Promise<string> {
	const parsed = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null));
	return parsed.success ? parsed.data.error : `HTTP ${String(response.status)}`;
}

export interface StatsApi {
	readonly http: HttpAccess;
	readonly host: string;
	readonly apiKey: string;
}

async function postQuery<T>(api: StatsApi, body: unknown, schema: z.ZodType<T>): Promise<T> {
	let response: Response;
	try {
		response = await api.http.fetch(`${api.host}/api/v2/query`, {
			method: "POST",
			headers: { Authorization: `Bearer ${api.apiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
		});
	} catch (error) {
		throw new StatsError(fetchFailureKind(error), error instanceof Error ? error.message : String(error));
	}

	if (!response.ok) throw new StatsError(kindOf(response.status), await errorDetail(response));

	const parsed = schema.safeParse(await response.json().catch(() => null));
	if (!parsed.success) throw new StatsError("unavailable", "Unexpected response from the Stats API");
	return parsed.data;
}

export async function queryStats(api: StatsApi, query: StatsQuery): Promise<readonly StatsRow[]> {
	return (await postQuery(api, query, responseSchema)).results;
}

/** Today's date (YYYY-MM-DD) in the site's time zone, which only Plausible knows. */
export const isoDateSchema = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/)
	.refine((day) => {
		const date = new Date(`${day}T00:00:00Z`);
		return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
	}, "not a calendar date");

export async function querySiteToday(api: StatsApi, siteId: string): Promise<string> {
	const resolved = await postQuery(api, { site_id: siteId, metrics: ["visitors"], date_range: "day" }, resolvedDaySchema);
	const day = isoDateSchema.safeParse(resolved.query.date_range[0].slice(0, 10));
	if (!day.success) throw new StatsError("unavailable", "Unexpected date from the Stats API");
	return day.data;
}
