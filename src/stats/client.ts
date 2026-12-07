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

const responseSchema = z.object({ results: z.array(rowSchema) });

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
const ssrfRefusalSchema = z.object({ cause: z.object({ code: z.literal("SSRF_BLOCKED") }) });

function fetchFailureKind(error: unknown): StatsErrorKind {
	return ssrfRefusalSchema.safeParse(error).success ? "blocked_host" : "unavailable";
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

export async function queryStats(api: StatsApi, query: StatsQuery): Promise<readonly StatsRow[]> {
	let response: Response;
	try {
		response = await api.http.fetch(`${api.host}/api/v2/query`, {
			method: "POST",
			headers: { Authorization: `Bearer ${api.apiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify(query),
			signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
		});
	} catch (error) {
		throw new StatsError(fetchFailureKind(error), error instanceof Error ? error.message : String(error));
	}

	if (!response.ok) throw new StatsError(kindOf(response.status), await errorDetail(response));

	const parsed = responseSchema.safeParse(await response.json().catch(() => null));
	if (!parsed.success) throw new StatsError("unavailable", "Unexpected response from the Stats API");
	return parsed.data.results;
}
