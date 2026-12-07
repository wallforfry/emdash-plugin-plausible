import { cachedQuery, type CachedStats } from "./cache.js";
import type { Dimension, Metric, StatsRow } from "./client.js";
import { type Period, periodRanges } from "./period.js";

export interface Totals {
	readonly visitors: number;
	readonly pageviews: number;
	readonly bounceRate: number;
	readonly visitDuration: number;
}

export interface Summary {
	readonly current: Totals;
	readonly previous: Totals;
}

export interface Point {
	readonly time: number;
	readonly visitors: number;
	readonly pageviews: number;
}

export interface BreakdownRow {
	readonly label: string;
	readonly visitors: number;
	readonly pageviews: number;
}

export type Breakdown = "pages" | "sources" | "countries";

const BREAKDOWN_DIMENSIONS: Readonly<Record<Breakdown, Dimension>> = {
	pages: "event:page",
	sources: "visit:source",
	countries: "visit:country_name",
};

export const BREAKDOWN_LIMIT = 10;

const TOTAL_METRICS: readonly Metric[] = ["visitors", "pageviews", "bounce_rate", "visit_duration"];

export interface ReportSource extends CachedStats {
	readonly siteId: string;
	/** `YYYY-MM-DD` in the site's time zone. */
	readonly today: string;
}

function metric(row: StatsRow | undefined, index: number): number {
	return row?.metrics[index] ?? 0;
}

function totals(rows: readonly StatsRow[]): Totals {
	const [row] = rows;
	return {
		visitors: metric(row, 0),
		pageviews: metric(row, 1),
		bounceRate: metric(row, 2),
		visitDuration: metric(row, 3),
	};
}

export async function summary(source: ReportSource, period: Period): Promise<Summary> {
	const ranges = periodRanges(period, source.today);
	const totalsOf = async (which: "current" | "previous") =>
		totals(
			await cachedQuery(source, `summary:${period}:${which}`, {
				site_id: source.siteId,
				date_range: ranges[which],
				metrics: TOTAL_METRICS,
			}),
		);
	const [current, previous] = await Promise.all([totalsOf("current"), totalsOf("previous")]);
	return { current, previous };
}

/**
 * Plausible omits days without visits; the chart reads them as gaps. Its buckets are calendar dates
 * in the site's timezone, and the chart renders timestamps in the viewer's: noon UTC keeps the date
 * the same for any viewer between UTC-11 and UTC+11, where midnight UTC moves it back a day west of UTC.
 */
const BUCKET_TIME = "T12:00:00Z";

export async function timeseries(source: ReportSource, period: Period): Promise<readonly Point[]> {
	const ranges = periodRanges(period, source.today);
	const rows = await cachedQuery(source, `timeseries:${period}`, {
		site_id: source.siteId,
		date_range: ranges.current,
		metrics: ["visitors", "pageviews"],
		dimensions: [ranges.interval],
	});
	return rows.flatMap((row) => {
		const time = Date.parse(`${row.dimensions[0] ?? ""}${BUCKET_TIME}`);
		return Number.isNaN(time) ? [] : [{ time, visitors: metric(row, 0), pageviews: metric(row, 1) }];
	});
}

export async function breakdown(source: ReportSource, period: Period, kind: Breakdown): Promise<readonly BreakdownRow[]> {
	const dimension = BREAKDOWN_DIMENSIONS[kind];
	const rows = await cachedQuery(source, `${kind}:${period}`, {
		site_id: source.siteId,
		date_range: periodRanges(period, source.today).current,
		metrics: ["visitors", "pageviews"],
		dimensions: [dimension],
		order_by: [["visitors", "desc"]],
		pagination: { limit: BREAKDOWN_LIMIT },
	});
	return rows.map((row) => ({ label: row.dimensions[0] ?? "", visitors: metric(row, 0), pageviews: metric(row, 1) }));
}
