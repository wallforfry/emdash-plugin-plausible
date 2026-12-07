import { cachedQuery, type CachedStats } from "./cache.js";
import type { Dimension, Metric, StatsRow } from "./client.js";
import { bucketDates, type Interval, type Period, periodRanges } from "./period.js";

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

/** `date` is a calendar date, `YYYY-MM-DD`: a day, or the first day of a month. */
export interface Point {
	readonly date: string;
	readonly visitors: number;
	readonly pageviews: number;
}

export interface Timeseries {
	readonly interval: Interval;
	readonly points: readonly Point[];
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

/** Plausible omits the days and months without visits; they count as zero. */
export async function timeseries(source: ReportSource, period: Period): Promise<Timeseries> {
	const ranges = periodRanges(period, source.today);
	const rows = await cachedQuery(source, `timeseries:${period}`, {
		site_id: source.siteId,
		date_range: ranges.current,
		metrics: ["visitors", "pageviews"],
		dimensions: [ranges.interval],
	});
	const byDate = new Map(rows.map((row) => [row.dimensions[0] ?? "", row]));
	const points = bucketDates(ranges).map((date) => {
		const row = byDate.get(date);
		return { date, visitors: metric(row, 0), pageviews: metric(row, 1) };
	});
	return { interval: ranges.interval, points };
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
