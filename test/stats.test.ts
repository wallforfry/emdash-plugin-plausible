import { describe, expect, it } from "vitest";

import { STATS_TTL_MS, cachedQuery } from "../src/stats/cache.js";
import { queryStats, type StatsQuery } from "../src/stats/client.js";
import { breakdown, summary, timeseries } from "../src/stats/reports.js";
import { fakeHttp, fakeKv } from "./fakes.js";

const NOW = Date.parse("2026-12-07T15:30:00Z");
const QUERY: StatsQuery = { site_id: "example.com", date_range: ["2026-12-01", "2026-12-07"], metrics: ["visitors"] };

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function api(respond: (url: string) => Response | Error) {
	const fake = fakeHttp(respond);
	return { ...fake, api: { http: fake.http, host: "https://stats.example.org", apiKey: "key-123" } };
}

function bodyOf(init: RequestInit | undefined): unknown {
	return typeof init?.body === "string" ? JSON.parse(init.body) : null;
}

describe("queryStats", () => {
	it("posts the query with the key and returns the rows", async () => {
		const { api: stats, calls } = api(() => json({ results: [{ dimensions: [], metrics: [42] }], meta: {} }));
		expect(await queryStats(stats, QUERY)).toEqual([{ dimensions: [], metrics: [42] }]);
		expect(calls[0]?.url).toBe("https://stats.example.org/api/v2/query");
		expect(calls[0]?.init).toMatchObject({
			method: "POST",
			headers: { Authorization: "Bearer key-123", "Content-Type": "application/json" },
		});
		expect(bodyOf(calls[0]?.init)).toEqual(QUERY);
	});

	it.each([
		[401, "unauthorized"],
		[403, "unauthorized"],
		[404, "not_found"],
		[429, "rate_limited"],
		[400, "rejected"],
		[503, "unavailable"],
	])("classifies HTTP %i as %s", async (status, kind) => {
		const { api: stats } = api(() => json({ error: "Invalid site_id" }, status));
		await expect(queryStats(stats, QUERY)).rejects.toMatchObject({ kind });
	});

	it("keeps Plausible's error message", async () => {
		const { api: stats } = api(() => json({ error: "Invalid site_id" }, 400));
		await expect(queryStats(stats, QUERY)).rejects.toThrow("Invalid site_id");
	});

	it("reports a network failure as unavailable", async () => {
		const { api: stats } = api(() => new Error("timeout"));
		await expect(queryStats(stats, QUERY)).rejects.toMatchObject({ kind: "unavailable" });
	});

	it("reports a host refused by EmDash's SSRF guard", async () => {
		const refusal = new Error('Plugin "plausible": blocked fetch to "localhost"', {
			cause: Object.assign(new Error("URLs targeting internal hosts are not allowed"), { code: "SSRF_BLOCKED" }),
		});
		const { api: stats } = api(() => refusal);
		await expect(queryStats(stats, QUERY)).rejects.toMatchObject({ kind: "blocked_host" });
	});

	it("rejects a response of the wrong shape", async () => {
		const { api: stats } = api(() => json({ results: [{ visitors: 42 }] }));
		await expect(queryStats(stats, QUERY)).rejects.toMatchObject({ kind: "unavailable" });
	});
});

describe("cachedQuery", () => {
	const ROWS = { results: [{ dimensions: [], metrics: [42] }] };

	it("serves a fresh entry without asking Plausible", async () => {
		const { kv } = fakeKv();
		const { api: stats, calls } = api(() => json(ROWS));
		await cachedQuery({ kv, api: stats, now: NOW }, "slot", QUERY);
		await cachedQuery({ kv, api: stats, now: NOW + STATS_TTL_MS - 1 }, "slot", QUERY);
		expect(calls).toHaveLength(1);
	});

	it("asks again when the entry expired or the query changed", async () => {
		const { kv, store } = fakeKv();
		const { api: stats, calls } = api(() => json(ROWS));
		await cachedQuery({ kv, api: stats, now: NOW }, "slot", QUERY);
		await cachedQuery({ kv, api: stats, now: NOW + STATS_TTL_MS }, "slot", QUERY);
		await cachedQuery({ kv, api: stats, now: NOW + STATS_TTL_MS }, "slot", { ...QUERY, date_range: ["2026-12-02", "2026-12-08"] });
		expect(calls).toHaveLength(3);
		expect([...store.keys()]).toEqual(["stats:slot"]);
	});

	it("serves expired rows when the refresh fails", async () => {
		const { kv } = fakeKv();
		const ok = api(() => json(ROWS));
		await cachedQuery({ kv, api: ok.api, now: NOW }, "slot", QUERY);
		const down = api(() => json({ error: "down" }, 503));
		expect(await cachedQuery({ kv, api: down.api, now: NOW + STATS_TTL_MS }, "slot", QUERY)).toEqual(ROWS.results);
	});

	it("passes the error on with nothing cached", async () => {
		const { kv } = fakeKv();
		const { api: stats } = api(() => json({ error: "bad key" }, 401));
		await expect(cachedQuery({ kv, api: stats, now: NOW }, "slot", QUERY)).rejects.toMatchObject({ kind: "unauthorized" });
	});
});

describe("reports", () => {
	function source(respond: (body: unknown) => unknown) {
		const fake = fakeHttp(() => new Error("unused"));
		const http = {
			fetch: (url: string, init?: RequestInit) => {
				fake.calls.push({ url, init });
				return Promise.resolve(json(respond(bodyOf(init))));
			},
		};
		return {
			calls: fake.calls,
			source: { kv: fakeKv().kv, api: { http, host: "https://plausible.io", apiKey: "k" }, now: NOW, siteId: "example.com" },
		};
	}

	it("compares the period totals with the previous period", async () => {
		const { source: s, calls } = source((body) => {
			const range = JSON.stringify(body);
			return { results: [{ dimensions: [], metrics: range.includes("2026-12-07") ? [120, 300, 40, 65] : [100, 250, 50, 60] }] };
		});
		expect(await summary(s, "7d")).toEqual({
			current: { visitors: 120, pageviews: 300, bounceRate: 40, visitDuration: 65 },
			previous: { visitors: 100, pageviews: 250, bounceRate: 50, visitDuration: 60 },
		});
		expect(calls).toHaveLength(2);
	});

	it("reads an empty period as zeros", async () => {
		const { source: s } = source(() => ({ results: [] }));
		expect((await summary(s, "30d")).current).toEqual({ visitors: 0, pageviews: 0, bounceRate: 0, visitDuration: 0 });
	});

	it("turns daily rows into chart points", async () => {
		const { source: s, calls } = source(() => ({
			results: [
				{ dimensions: ["2026-12-01"], metrics: [3, 5] },
				{ dimensions: ["not a date"], metrics: [1, 1] },
				{ dimensions: ["2026-12-02"], metrics: [null, 2] },
			],
		}));
		expect(await timeseries(s, "7d")).toEqual([
			{ time: Date.UTC(2026, 11, 1, 12), visitors: 3, pageviews: 5 },
			{ time: Date.UTC(2026, 11, 2, 12), visitors: 0, pageviews: 2 },
		]);
		expect(bodyOf(calls[0]?.init)).toMatchObject({ dimensions: ["time:day"] });
	});

	it("asks for the top 10 by visitors", async () => {
		const { source: s, calls } = source(() => ({ results: [{ dimensions: ["/blog"], metrics: [9, 14] }] }));
		expect(await breakdown(s, "12mo", "pages")).toEqual([{ label: "/blog", visitors: 9, pageviews: 14 }]);
		expect(bodyOf(calls[0]?.init)).toMatchObject({
			dimensions: ["event:page"],
			order_by: [["visitors", "desc"]],
			pagination: { limit: 10 },
			date_range: ["2026-01-01", "2026-12-07"],
		});
	});
});
