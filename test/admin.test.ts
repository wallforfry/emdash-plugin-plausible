import type { Block } from "@emdash-cms/blocks";
import { validateBlockResponse } from "@emdash-cms/blocks/server";
import type { KVAccess, PluginContext } from "emdash";
import { describe, expect, it } from "vitest";

import { breakdownTabs, chartBlock, dashboardLink, statsBlock } from "../src/admin/blocks.js";
import { bucketLabel, change, count, duration, percent } from "../src/admin/format.js";
import { audience } from "../src/admin/route.js";
import { fakeKv, fakeLog, fakeSettings } from "./fakes.js";

const NOW = Date.parse("2026-12-07T15:30:00Z");
const READY = { domain: "example.com", apiKey: "key-123" };

interface Setup {
	readonly settings?: Readonly<Record<string, unknown>>;
	readonly status?: number;
	readonly http?: boolean;
	readonly unreadable?: readonly string[];
	readonly siteToday?: string;
	readonly kv?: KVAccess;
}

function context({ settings = READY, status = 200, http = true, unreadable = [], siteToday = "2026-12-07", kv = fakeKv().kv }: Setup = {}) {
	const queries: unknown[] = [];
	const resolvedDay = { date_range: [`${siteToday}T00:00:00+01:00`, `${siteToday}T23:59:59+01:00`] };
	const log = fakeLog();
	const ctx: PluginContext = {
		plugin: { id: "plausible", version: "0.0.0" },
		storage: {},
		kv,
		settings: fakeSettings(settings, unreadable),
		log: log.log,
		site: { name: "Example", url: "https://example.com", locale: "en" },
		url: (path) => `https://example.com${path}`,
		...(http && {
			http: {
				fetch: (_url: string, init?: RequestInit) => {
					const query: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : null;
					const asksToday = typeof query === "object" && query !== null && "date_range" in query && query.date_range === "day";
					if (!asksToday) queries.push(query);
					const results = [{ dimensions: ["2026-12-01"], metrics: [10, 20, 30, 40] }];
					const body = status === 200 ? { results, query: resolvedDay } : { error: "no" };
					return Promise.resolve(new Response(JSON.stringify(body), { status }));
				},
			},
		}),
	};
	return { ctx, queries, entries: log.entries };
}

function types(blocks: readonly Block[]): string[] {
	return blocks.map((block) => block.type);
}

describe("audience route", () => {
	it.each<[string, Setup, unknown]>([
		["page", {}, { type: "page_load", page: "/" }],
		["widget", {}, { type: "page_load", page: "widget:audience" }],
		["12 months", {}, { type: "block_action", action_id: "period", value: "12mo", page: "/" }],
		["setup notice", { settings: { domain: "example.com" } }, { type: "page_load", page: "/" }],
		["unreadable key", { unreadable: ["apiKey"] }, { type: "page_load", page: "/" }],
		["error banner", { status: 401 }, { type: "page_load", page: "/" }],
	])("answers valid Block Kit for the %s", async (_label, setup, interaction) => {
		const { ctx } = context(setup);
		const response = await audience(interaction, ctx, NOW);
		expect(validateBlockResponse(response, { pluginPagePaths: ["/"] })).toEqual({ valid: true, errors: [] });
	});

	it("renders the full page on load", async () => {
		const { ctx, queries } = context();
		const response = await audience({ type: "page_load", page: "/" }, ctx, NOW);
		expect(types(response.blocks)).toEqual(["header", "actions", "stats", "chart", "tab", "actions"]);
		expect(queries).toHaveLength(6);
		expect(queries).toContainEqual(expect.objectContaining({ site_id: "example.com", date_range: ["2026-11-08", "2026-12-07"] }));
	});

	it("renders the compact widget over 7 days", async () => {
		const { ctx, queries } = context();
		const response = await audience({ type: "page_load", page: "widget:audience" }, ctx, NOW);
		expect(types(response.blocks)).toEqual(["stats", "chart", "context"]);
		expect(queries).toContainEqual(expect.objectContaining({ date_range: ["2026-12-01", "2026-12-07"] }));
	});

	it("switches period from the picker", async () => {
		const { ctx, queries } = context();
		const response = await audience({ type: "block_action", action_id: "period", value: "12mo", page: "/" }, ctx, NOW);
		expect(response.blocks[1]).toMatchObject({ elements: [{ initial_value: "12mo" }] });
		expect(queries).toContainEqual(expect.objectContaining({ date_range: ["2026-01-01", "2026-12-07"] }));
	});

	it("ends the period on today in the site's time zone", async () => {
		const { ctx, queries } = context({ siteToday: "2026-12-08" });
		await audience({ type: "page_load", page: "/" }, ctx, NOW);
		expect(queries).toContainEqual(expect.objectContaining({ date_range: ["2026-11-09", "2026-12-08"] }));
	});

	it("ignores an unknown period", async () => {
		const { ctx } = context();
		const response = await audience({ type: "block_action", action_id: "period", value: "all", page: "/" }, ctx, NOW);
		expect(response.blocks[1]).toMatchObject({ elements: [{ initial_value: "30d" }] });
	});

	it.each([
		["no domain", { apiKey: "key" }, "set the site domain"],
		["no API key", { domain: "example.com" }, "add a stats api key"],
		["invalid settings", { domain: "not a domain", apiKey: "key" }, "tracking is off"],
	])("explains the setup with %s", async (_label, settings, text) => {
		const { ctx, queries } = context({ settings });
		const response = await audience({ type: "page_load", page: "/" }, ctx, NOW);
		expect(types(response.blocks)).toEqual(["empty"]);
		expect(JSON.stringify(response.blocks).toLowerCase()).toContain(text);
		expect(queries).toEqual([]);
	});

	it.each(["/", "widget:audience"])("names the invalid settings on %s", async (page) => {
		const { ctx } = context({ settings: { domain: "pas un domaine", host: "ftp://stats.example.org", apiKey: "key" } });
		const response = await audience({ type: "page_load", page }, ctx, NOW);
		expect(response.blocks).toEqual([
			{
				type: "empty",
				title: "Plausible is not connected",
				description:
					'Tracking is off until these settings are fixed (Plugins, gear icon on Plausible Analytics). Site domain: "pas un domaine" is not a domain name. Plausible host: Not an http or https address.',
			},
		]);
	});

	it("asks for the key again when EmDash can no longer decrypt it", async () => {
		const { ctx, queries, entries } = context({ unreadable: ["apiKey"] });
		const response = await audience({ type: "page_load", page: "/" }, ctx, NOW);
		expect(types(response.blocks)).toEqual(["empty"]);
		expect(JSON.stringify(response.blocks)).toContain("EMDASH_ENCRYPTION_KEY");
		expect(queries).toEqual([]);
		expect(entries.map((entry) => entry.level)).toEqual(["warn"]);
	});

	it("says when the figures come from the cache", async () => {
		const { kv } = fakeKv();
		await audience({ type: "page_load", page: "/" }, context({ kv }).ctx, NOW);
		const later = NOW + 12 * 60 * 1000;
		const response = await audience({ type: "page_load", page: "/" }, context({ kv, status: 503 }).ctx, later);
		expect(types(response.blocks)).toEqual(["banner", "header", "actions", "stats", "chart", "tab", "actions"]);
		expect(response.blocks[0]).toMatchObject({ variant: "alert", description: "These figures are from up to 12 min ago." });
		expect(validateBlockResponse(response, { pluginPagePaths: ["/"] })).toEqual({ valid: true, errors: [] });
	});

	it("gives the age of the oldest answer from the cache", async () => {
		const { kv } = fakeKv();
		await audience({ type: "page_load", page: "/" }, context({ kv }).ctx, NOW);
		await audience({ type: "page_load", page: "widget:audience" }, context({ kv }).ctx, NOW + 6 * 60 * 1000);
		const response = await audience({ type: "page_load", page: "/" }, context({ kv, status: 503 }).ctx, NOW + 12 * 60 * 1000);
		expect(response.blocks[0]).toMatchObject({ description: "These figures are from up to 12 min ago." });
	});

	it("shows fresh figures without a notice", async () => {
		const { kv } = fakeKv();
		await audience({ type: "page_load", page: "/" }, context({ kv }).ctx, NOW);
		const response = await audience({ type: "page_load", page: "/" }, context({ kv }).ctx, NOW + 60 * 1000);
		expect(types(response.blocks)).toEqual(["header", "actions", "stats", "chart", "tab", "actions"]);
	});

	it("shows Plausible's reason for a rejected query", async () => {
		const { ctx } = context({ status: 402 });
		const response = await audience({ type: "page_load", page: "/" }, ctx, NOW);
		expect(JSON.stringify(response.blocks)).toContain("Plausible rejected the query. no");
	});

	it("shows Plausible's refusal as a banner", async () => {
		const { ctx, entries } = context({ status: 401 });
		const response = await audience({ type: "page_load", page: "/" }, ctx, NOW);
		expect(response.blocks).toEqual([expect.objectContaining({ type: "banner", variant: "error" })]);
		expect(JSON.stringify(response.blocks)).toContain("Stats API key");
		expect(entries.map((entry) => entry.level)).toEqual(["warn"]);
	});

	it("reports a missing network capability", async () => {
		const { ctx } = context({ http: false });
		const response = await audience({ type: "page_load", page: "/" }, ctx, NOW);
		expect(types(response.blocks)).toEqual(["banner"]);
	});

	it("answers an unreadable interaction with no blocks", async () => {
		const { ctx, queries } = context();
		expect(await audience({ type: "unknown" }, ctx, NOW)).toEqual({ blocks: [] });
		expect(queries).toEqual([]);
	});
});

describe("blocks", () => {
	it("names the visits Plausible could not attribute", () => {
		const row = { visitors: 3, pageviews: 4 };
		const tabs = breakdownTabs({ pages: [], sources: [], countries: [{ label: "", ...row }, { label: "France", ...row }] });
		expect(tabs).toMatchObject({
			panels: [{}, {}, { blocks: [{ rows: [{ label: "Unknown" }, { label: "France" }] }] }],
		});
	});

	it("leaves a rising bounce rate uncoloured", () => {
		const totals = { visitors: 10, pageviews: 20, bounceRate: 60, visitDuration: 30 };
		const block = statsBlock({ current: totals, previous: { ...totals, bounceRate: 50 } });
		expect(block).toMatchObject({ items: [{}, {}, { label: "Bounce rate", description: "+20% vs previous period", trend: "neutral" }, {}] });
	});

	it("labels the chart with the site's calendar dates", () => {
		const points = [{ date: "2026-12-01", visitors: 3, pageviews: 5 }];
		expect(chartBlock({ interval: "time:day", points }, 200)).toMatchObject({
			config: { chart_type: "custom", options: { xAxis: { type: "category", data: ["Dec 1"] }, series: [{ data: [3] }, { data: [5] }] } },
		});
	});

	it("links to the site's dashboard in Plausible", () => {
		expect(dashboardLink("https://plausible.io", "example.com")).toMatchObject({
			type: "actions",
			elements: [{ type: "link", target: { kind: "external", url: "https://plausible.io/example.com" } }],
		});
	});
});

describe("formatting", () => {
	it("formats a bucket date the same in every time zone", () => {
		expect([bucketLabel("2026-12-01", "time:day"), bucketLabel("2026-12-01", "time:month")]).toEqual(["Dec 1", "Dec 2026"]);
	});

	it("formats counts, durations and rates", () => {
		expect([count(950), count(12_400), count(3_200_000)]).toEqual(["950", "12.4K", "3.2M"]);
		expect([duration(42), duration(125.4), duration(0)]).toEqual(["42s", "2m 5s", "0s"]);
		expect(percent(41.6)).toBe("42%");
	});

	it("describes the change from the previous period", () => {
		expect(change(120, 100)).toEqual({ description: "+20% vs previous period", trend: "up" });
		expect(change(80, 100)).toEqual({ description: "-20% vs previous period", trend: "down" });
		expect(change(100, 100)).toEqual({ description: "0% vs previous period", trend: "neutral" });
		expect(change(5, 0)).toEqual({ description: "new", trend: "up" });
		expect(change(0, 0)).toEqual({ trend: "neutral" });
	});
});
