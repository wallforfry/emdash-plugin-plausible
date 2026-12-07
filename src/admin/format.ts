import type { StatItem } from "@emdash-cms/blocks";

const COUNT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export function count(value: number): string {
	return COUNT.format(value);
}

export function duration(seconds: number): string {
	const rounded = Math.round(seconds);
	const minutes = Math.floor(rounded / 60);
	return minutes === 0 ? `${String(rounded)}s` : `${String(minutes)}m ${String(rounded % 60)}s`;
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
