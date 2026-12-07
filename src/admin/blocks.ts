import type { Block } from "@emdash-cms/blocks";

import { formatIssue, type SettingIssue } from "../settings.js";
import type { StatsErrorKind } from "../stats/client.js";
import { type Period, PERIOD_LABELS, PERIODS } from "../stats/period.js";
import type { Breakdown, BreakdownRow, Summary, Timeseries } from "../stats/reports.js";
import { bucketLabel, change, count, duration, percent } from "./format.js";

export const PERIOD_ACTION = "period";

const VISITORS_COLOR = "#5850EC";
const PAGEVIEWS_COLOR = "#A5B4FC";

export function statsBlock(summary: Summary): Block {
	const { current, previous } = summary;
	return {
		type: "stats",
		items: [
			{ label: "Unique visitors", value: count(current.visitors), ...change(current.visitors, previous.visitors) },
			{ label: "Pageviews", value: count(current.pageviews), ...change(current.pageviews, previous.pageviews) },
			{
				label: "Bounce rate",
				value: percent(current.bounceRate),
				...change(current.bounceRate, previous.bounceRate),
				// The stats block shows a rise in green; a higher bounce rate is no improvement.
				trend: "neutral",
			},
			{
				label: "Visit duration",
				value: duration(current.visitDuration),
				...change(current.visitDuration, previous.visitDuration),
			},
		],
	};
}

function lineSeries(name: string, color: string, data: readonly number[]) {
	return { type: "line", name, color, data, showSymbol: false, areaStyle: { color, opacity: 0.12 } };
}

/**
 * A category axis of preformatted dates. The timeseries chart takes timestamps
 * and shows them in the viewer's time zone, which moved Plausible's calendar
 * dates by a day for some viewers.
 */
export function chartBlock({ interval, points }: Timeseries, height: number): Block {
	return {
		type: "chart",
		config: {
			chart_type: "custom",
			height,
			options: {
				grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
				tooltip: { trigger: "axis" },
				xAxis: { type: "category", boundaryGap: false, data: points.map((point) => bucketLabel(point.date, interval)) },
				yAxis: { type: "value", minInterval: 1 },
				series: [
					lineSeries("Visitors", VISITORS_COLOR, points.map((point) => point.visitors)),
					lineSeries("Pageviews", PAGEVIEWS_COLOR, points.map((point) => point.pageviews)),
				],
			},
		},
	};
}

export function periodPicker(period: Period): Block {
	return {
		type: "actions",
		elements: [
			{
				type: "select",
				action_id: PERIOD_ACTION,
				label: "Period",
				initial_value: period,
				options: PERIODS.map((value) => ({ value, label: PERIOD_LABELS[value] })),
			},
		],
	};
}

/** Plausible reports visits it could not attribute, such as an unlocated IP, under an empty name. */
const UNKNOWN_LABEL = "Unknown";

const BREAKDOWN_TITLES: Readonly<Record<Breakdown, { readonly tab: string; readonly column: string }>> = {
	pages: { tab: "Top pages", column: "Page" },
	sources: { tab: "Sources", column: "Source" },
	countries: { tab: "Countries", column: "Country" },
};

function breakdownTable(kind: Breakdown, rows: readonly BreakdownRow[]): Block {
	return {
		type: "table",
		block_id: kind,
		page_action_id: `${kind}_page`,
		columns: [
			{ key: "label", label: BREAKDOWN_TITLES[kind].column, format: kind === "pages" ? "code" : "text" },
			{ key: "visitors", label: "Visitors", format: "number" },
			{ key: "pageviews", label: "Pageviews", format: "number" },
		],
		rows: rows.map((row) => ({ label: row.label === "" ? UNKNOWN_LABEL : row.label, visitors: row.visitors, pageviews: row.pageviews })),
		empty_text: "No visits in this period.",
	};
}

export function breakdownTabs(breakdowns: Readonly<Record<Breakdown, readonly BreakdownRow[]>>): Block {
	const kinds: readonly Breakdown[] = ["pages", "sources", "countries"];
	return {
		type: "tab",
		panels: kinds.map((kind) => ({ label: BREAKDOWN_TITLES[kind].tab, blocks: [breakdownTable(kind, breakdowns[kind])] })),
	};
}

export function dashboardLink(host: string, siteId: string): Block {
	return {
		type: "actions",
		elements: [
			{
				type: "link",
				label: "Open the full dashboard in Plausible",
				target: { kind: "external", url: `${host}/${encodeURIComponent(siteId)}` },
			},
		],
	};
}

const ERROR_MESSAGES: Readonly<Record<StatsErrorKind, string>> = {
	unauthorized: "Plausible refused the Stats API key. Check that it is a Stats API key of the team that owns the site.",
	not_found: "Plausible does not know this site. Check the site domain in the plugin settings.",
	rate_limited: "Plausible's request limit is reached. The figures come back within the hour.",
	rejected: "Plausible rejected the query.",
	unavailable: "Plausible cannot be reached right now. If this lasts, check the Plausible host in the plugin settings.",
	blocked_host:
		"EmDash refuses requests to local and private addresses. Set a Plausible host that resolves to a public address.",
};

const MINUTE_MS = 60 * 1000;

/** Shown above figures that come from the cache because Plausible did not answer. */
export function staleNotice(oldestFetchedAt: number, now: number): Block {
	const minutes = Math.max(1, Math.round((now - oldestFetchedAt) / MINUTE_MS));
	return {
		type: "banner",
		variant: "alert",
		title: "Plausible did not answer",
		description: `These figures are from up to ${String(minutes)} min ago.`,
	};
}

/** Only a rejected query carries Plausible's own reason, such as a plan without Stats API access. */
export function errorBanner(kind: StatsErrorKind, detail?: string): Block {
	const description = kind === "rejected" && detail ? `${ERROR_MESSAGES[kind]} ${detail}` : ERROR_MESSAGES[kind];
	return { type: "banner", variant: "error", title: "Statistics unavailable", description };
}

const NOT_CONNECTED = "Plausible is not connected";

export function setupNotice(missing: "domain" | "apiKey" | "unreadableKey"): Block {
	const description = {
		domain: "Set the site domain in the plugin settings (Plugins, gear icon on Plausible Analytics).",
		apiKey: "Add a Stats API key in the plugin settings to show the audience here. Tracking works without it.",
		unreadableKey:
			"The Stats API key cannot be decrypted, because EMDASH_ENCRYPTION_KEY changed. Enter the key again in the plugin settings.",
	}[missing];
	return { type: "empty", title: NOT_CONNECTED, description };
}

/** Tracking is off too: the editor sees nothing else telling them which setting to fix. */
export function invalidSettingsNotice(issues: readonly SettingIssue[]): Block {
	const fixes = issues.map((issue) => `${formatIssue(issue)}.`).join(" ");
	return {
		type: "empty",
		title: NOT_CONNECTED,
		description: `Tracking is off until these settings are fixed (Plugins, gear icon on Plausible Analytics). ${fixes}`,
	};
}
