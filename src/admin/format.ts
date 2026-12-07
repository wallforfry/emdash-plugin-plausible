import type { StatItem } from "@emdash-cms/blocks";

import type { Interval } from "../stats/period.js";

const COUNT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export function count(value: number): string {
	return COUNT.format(value);
}

export function duration(seconds: number): string {
	const rounded = Math.round(seconds);
	const minutes = Math.floor(rounded / 60);
	return minutes === 0 ? `${String(rounded)}s` : `${String(minutes)}m ${String(rounded % 60)}s`;
}

const BUCKET_FORMATS: Readonly<Record<Interval, Intl.DateTimeFormat>> = {
	"time:day": new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }),
	"time:month": new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" }),
};

/** A calendar date read in UTC, so every viewer sees the site's date whatever their own time zone. */
export function bucketLabel(date: string, interval: Interval): string {
	return BUCKET_FORMATS[interval].format(new Date(`${date}T00:00:00Z`));
}

export function percent(value: number): string {
	return `${String(Math.round(value))}%`;
}

/** Change relative to the previous period; no figure when there was nothing to compare with. */
export function change(current: number, previous: number): Pick<StatItem, "description" | "trend"> {
	if (previous === 0) return current === 0 ? { trend: "neutral" } : { description: "new", trend: "up" };
	const ratio = Math.round(((current - previous) / previous) * 100);
	const sign = ratio > 0 ? "+" : "";
	return {
		description: `${sign}${String(ratio)}% vs previous period`,
		trend: ratio > 0 ? "up" : ratio < 0 ? "down" : "neutral",
	};
}
