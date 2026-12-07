export const PERIODS = ["7d", "30d", "12mo"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABELS: Readonly<Record<Period, string>> = {
	"7d": "Last 7 days",
	"30d": "Last 30 days",
	"12mo": "Last 12 months",
};

export type DateRange = readonly [start: string, end: string];

export type Interval = "time:day" | "time:month";

export interface PeriodRanges {
	readonly current: DateRange;
	readonly previous: DateRange;
	readonly interval: Interval;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isoDate(date: Date): string {
	return date.toISOString().slice(0, 10);
}

function lastDays(today: Date, days: number): PeriodRanges {
	const start = new Date(today.getTime() - (days - 1) * DAY_MS);
	const previousEnd = new Date(start.getTime() - DAY_MS);
	const previousStart = new Date(previousEnd.getTime() - (days - 1) * DAY_MS);
	return {
		current: [isoDate(start), isoDate(today)],
		previous: [isoDate(previousStart), isoDate(previousEnd)],
		interval: "time:day",
	};
}

function monthStart(today: Date, monthsBack: number): Date {
	return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - monthsBack, 1));
}

/** The same day one year earlier, or the last day of that month when it is shorter (29 February). */
function yearEarlier(today: Date): Date {
	const year = today.getUTCFullYear() - 1;
	const month = today.getUTCMonth();
	const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	return new Date(Date.UTC(year, month, Math.min(today.getUTCDate(), lastDay)));
}

/**
 * The current month counts as the 12th, so the chart ends on today. The
 * previous period is the same span one year earlier, so a partial month is
 * compared with the same part of that month.
 */
function lastTwelveMonths(today: Date): PeriodRanges {
	const start = monthStart(today, 11);
	const previousStart = monthStart(today, 23);
	const previousEnd = yearEarlier(today);
	return {
		current: [isoDate(start), isoDate(today)],
		previous: [isoDate(previousStart), isoDate(previousEnd)],
		interval: "time:month",
	};
}

/**
 * Explicit date ranges rather than Plausible's `"7d"` shortcuts, so the
 * previous period has the same span and the comparison is fair. `siteToday`
 * is a `YYYY-MM-DD` date in the site's time zone, where Plausible reads them.
 */
export function periodRanges(period: Period, siteToday: string): PeriodRanges {
	const today = new Date(`${siteToday}T00:00:00Z`);
	switch (period) {
		case "7d":
			return lastDays(today, 7);
		case "30d":
			return lastDays(today, 30);
		case "12mo":
			return lastTwelveMonths(today);
	}
}

function nextBucket(date: Date, interval: Interval): Date {
	return interval === "time:day"
		? new Date(date.getTime() + DAY_MS)
		: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
}

/** Each day, or the first day of each month, of the current range: Plausible's bucket dates. */
export function bucketDates({ current: [start, end], interval }: PeriodRanges): readonly string[] {
	const last = new Date(`${end}T00:00:00Z`);
	const first = new Date(`${start}T00:00:00Z`);
	const step = (date: Date): readonly string[] => (date > last ? [] : [isoDate(date), ...step(nextBucket(date, interval))]);
	return step(first);
}

export function isPeriod(value: unknown): value is Period {
	return PERIODS.some((period) => period === value);
}
