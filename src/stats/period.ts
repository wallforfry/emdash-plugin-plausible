export const PERIODS = ["7d", "30d", "12mo"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABELS: Readonly<Record<Period, string>> = {
	"7d": "Last 7 days",
	"30d": "Last 30 days",
	"12mo": "Last 12 months",
};

export type DateRange = readonly [start: string, end: string];

export interface PeriodRanges {
	readonly current: DateRange;
	readonly previous: DateRange;
	readonly interval: "time:day" | "time:month";
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isoDate(date: Date): string {
	return date.toISOString().slice(0, 10);
}

function utcDay(time: number): Date {
	const date = new Date(time);
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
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

/** The current month counts as the 12th, so the chart ends on today. */
function lastTwelveMonths(today: Date): PeriodRanges {
	const start = monthStart(today, 11);
	const previousStart = monthStart(today, 23);
	const previousEnd = new Date(start.getTime() - DAY_MS);
	return {
		current: [isoDate(start), isoDate(today)],
		previous: [isoDate(previousStart), isoDate(previousEnd)],
		interval: "time:month",
	};
}

/**
 * Explicit date ranges rather than Plausible's `"7d"` shortcuts, so the
 * previous period is the same length and the comparison is fair. Dates are
 * read by Plausible in the site's time zone.
 */
export function periodRanges(period: Period, now: number): PeriodRanges {
	const today = utcDay(now);
	switch (period) {
		case "7d":
			return lastDays(today, 7);
		case "30d":
			return lastDays(today, 30);
		case "12mo":
			return lastTwelveMonths(today);
	}
}

export function isPeriod(value: unknown): value is Period {
	return PERIODS.some((period) => period === value);
}
