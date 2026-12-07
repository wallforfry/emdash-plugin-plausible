import { describe, expect, it } from "vitest";

import { MAX_STALE_MS, STATS_TTL_MS, cachedQuery, cachedSiteToday } from "../src/stats/cache.js";
import { querySiteToday, queryStats, type StatsQuery } from "../src/stats/client.js";
import { breakdown, summary, timeseries } from "../src/stats/reports.js";
import { fakeHttp, fakeKv, fakeLog } from "./fakes.js";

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

	it.each(["Could not resolve hostname: DoH lookup failed", "Hostname resolved to no addresses"])(
		"reports a DNS failure the SSRF guard wraps as unavailable (%s)",
		async (message) => {
			const failure = new Error('Plugin "plausible": blocked fetch to "stats.example.org"', {
				cause: Object.assign(new Error(message), { code: "SSRF_BLOCKED" }),
			});
			const { api: stats } = api(() => failure);
			await expect(queryStats(stats, QUERY)).rejects.toMatchObject({ kind: "unavailable" });
		},
	);

	it("reads today in the site's time zone from the resolved query", async () => {
		const { api: stats, calls } = api(() => json({ results: [], query: { date_range: ["2026-12-08T00:00:00+09:00", "2026-12-08T23:59:59+09:00"] } }));
		expect(await querySiteToday(stats, "example.com")).toBe("2026-12-08");
		expect(bodyOf(calls[0]?.init)).toEqual({ site_id: "example.com", metrics: ["visitors"], date_range: "day" });
	});

	it("rejects a resolved query without a date", async () => {
		const { api: stats } = api(() => json({ results: [], query: { date_range: "day" } }));
		await expect(querySiteToday(stats, "example.com")).rejects.toMatchObject({ kind: "unavailable" });
	});

	it("rejects a response of the wrong shape", async () => {
		const { api: stats } = api(() => json({ results: [{ visitors: 42 }] }));
		await expect(queryStats(stats, QUERY)).rejects.toMatchObject({ kind: "unavailable" });
	});
});

describe("cachedQuery", () => {
	const ROWS = { results: [{ dimensions: [], metrics: [42] }] };
	const { log } = fakeLog();

	it("serves a fresh entry without asking Plausible", async () => {
		const { kv } = fakeKv();
		const { api: stats, calls } = api(() => json(ROWS));
		await cachedQuery({ kv, log, api: stats, now: NOW }, "slot", QUERY);
		await cachedQuery({ kv, log, api: stats, now: NOW + STATS_TTL_MS - 1 }, "slot", QUERY);
		expect(calls).toHaveLength(1);
	});

	it("asks again when the entry expired or the query changed", async () => {
		const { kv, store } = fakeKv();
		const { api: stats, calls } = api(() => json(ROWS));
		await cachedQuery({ kv, log, api: stats, now: NOW }, "slot", QUERY);
		await cachedQuery({ kv, log, api: stats, now: NOW + STATS_TTL_MS }, "slot", QUERY);
		await cachedQuery({ kv, log, api: stats, now: NOW + STATS_TTL_MS }, "slot", { ...QUERY, date_range: ["2026-12-02", "2026-12-08"] });
		expect(calls).toHaveLength(3);
		expect([...store.keys()]).toEqual(["stats:slot"]);
	});

	it.each([503, 429])("serves expired rows when the refresh fails with HTTP %i", async (status) => {
		const { kv } = fakeKv();
		const ok = api(() => json(ROWS));
		await cachedQuery({ kv, log, api: ok.api, now: NOW }, "slot", QUERY);
		const down = api(() => json({ error: "down" }, status));
		expect(await cachedQuery({ kv, log, api: down.api, now: NOW + STATS_TTL_MS }, "slot", QUERY)).toEqual(ROWS.results);
	});

	it("gives up on expired rows an hour old", async () => {
		const { kv } = fakeKv();
		await cachedQuery({ kv, log, api: api(() => json(ROWS)).api, now: NOW }, "slot", QUERY);
		const down = api(() => json({ error: "down" }, 503)).api;
		await expect(cachedQuery({ kv, log, api: down, now: NOW + MAX_STALE_MS }, "slot", QUERY)).rejects.toMatchObject({ kind: "unavailable" });
	});

	it.each([
		[401, "unauthorized"],
		[404, "not_found"],
		[400, "rejected"],
	])("passes HTTP %i on over expired rows", async (status, kind) => {
		const { kv } = fakeKv();
		await cachedQuery({ kv, log, api: api(() => json(ROWS)).api, now: NOW }, "slot", QUERY);
		const refused = api(() => json({ error: "no" }, status));
		await expect(cachedQuery({ kv, log, api: refused.api, now: NOW + STATS_TTL_MS }, "slot", QUERY)).rejects.toMatchObject({ kind });
	});

	it("asks again when the Plausible host changed", async () => {
		const { kv } = fakeKv();
		const first = api(() => json(ROWS));
		await cachedQuery({ kv, log, api: first.api, now: NOW }, "slot", QUERY);
		const other = api(() => json(ROWS));
		await cachedQuery({ kv, log, api: { ...other.api, host: "https://plausible.example.net" }, now: NOW + 1 }, "slot", QUERY);
		expect(other.calls).toHaveLength(1);
	});

	it("asks again when the API key changed", async () => {
		const { kv } = fakeKv();
		await cachedQuery({ kv, log, api: api(() => json(ROWS)).api, now: NOW }, "slot", QUERY);
		const other = api(() => json(ROWS));
		await cachedQuery({ kv, log, api: { ...other.api, apiKey: "key-456" }, now: NOW + 1 }, "slot", QUERY);
		expect(other.calls).toHaveLength(1);
	});

	it("keeps the API key out of the store", async () => {
		const { kv, store } = fakeKv();
		await cachedQuery({ kv, log, api: api(() => json(ROWS)).api, now: NOW }, "slot", QUERY);
		const { apiKey } = api(() => json(ROWS)).api;
		expect(JSON.stringify([...store])).not.toContain(apiKey);
	});

	describe("site today", () => {
		const resolved = (day: string) => json({ results: [], query: { date_range: [`${day}T00:00:00+01:00`, `${day}T23:59:59+01:00`] } });

		it("serves a past answer during an outage of under an hour", async () => {
			const { kv } = fakeKv();
			await cachedSiteToday({ kv, log, api: api(() => resolved("2026-12-07")).api, now: NOW }, "example.com");
			const down = api(() => json({ error: "down" }, 503)).api;
			expect(await cachedSiteToday({ kv, log, api: down, now: NOW + MAX_STALE_MS - 1 }, "example.com")).toBe("2026-12-07");
		});

		it("gives up on a past answer an hour old", async () => {
			const { kv } = fakeKv();
			await cachedSiteToday({ kv, log, api: api(() => resolved("2026-12-07")).api, now: NOW }, "example.com");
			const down = api(() => json({ error: "down" }, 503)).api;
			await expect(cachedSiteToday({ kv, log, api: down, now: NOW + MAX_STALE_MS }, "example.com")).rejects.toMatchObject({
				kind: "unavailable",
			});
		});

		it("rejects a resolved date that does not exist", async () => {
			const { kv } = fakeKv();
			await expect(cachedSiteToday({ kv, log, api: api(() => resolved("2026-13-45")).api, now: NOW }, "example.com")).rejects.toMatchObject({
				kind: "unavailable",
			});
		});

		it("asks again over a malformed stored date", async () => {
			const { kv, store } = fakeKv();
			await cachedSiteToday({ kv, log, api: api(() => resolved("2026-12-07")).api, now: NOW }, "example.com");
			store.forEach((entry, key) => {
				if (typeof entry === "object" && entry !== null) store.set(key, { ...entry, value: "yesterday" });
			});
			const fresh = api(() => resolved("2026-12-07"));
			expect(await cachedSiteToday({ kv, log, api: fresh.api, now: NOW + 1 }, "example.com")).toBe("2026-12-07");
			expect(fresh.calls).toHaveLength(1);
		});
	});

	it("queries Plausible when the store cannot be read or written", async () => {
		const { kv } = fakeKv();
		const logged = fakeLog();
		const broken = { ...kv, get: () => Promise.reject(new Error("kv down")), set: () => Promise.reject(new Error("kv down")) };
		const { api: stats, calls } = api(() => json(ROWS));
		expect(await cachedQuery({ kv: broken, log: logged.log, api: stats, now: NOW }, "slot", QUERY)).toEqual(ROWS.results);
		expect(calls).toHaveLength(1);
		expect(logged.entries.map((entry) => entry.level)).toEqual(["warn", "warn"]);
	});

	it("passes the error on with nothing cached", async () => {
		const { kv } = fakeKv();
		const { api: stats } = api(() => json({ error: "bad key" }, 401));
		await expect(cachedQuery({ kv, log, api: stats, now: NOW }, "slot", QUERY)).rejects.toMatchObject({ kind: "unauthorized" });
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
			source: { kv: fakeKv().kv, log: fakeLog().log, api: { http, host: "https://plausible.io", apiKey: "k" }, now: NOW, siteId: "example.com", today: "2026-12-07" },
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

	it("turns daily rows into one point per day, zero where Plausible has none", async () => {
		const { source: s, calls } = source(() => ({
			results: [
				{ dimensions: ["2026-12-01"], metrics: [3, 5] },
				{ dimensions: ["not a date"], metrics: [1, 1] },
				{ dimensions: ["2026-12-03"], metrics: [null, 2] },
			],
		}));
		const { interval, points } = await timeseries(s, "7d");
		expect(interval).toBe("time:day");
		expect(points.map((point) => point.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]);
		expect(points.slice(0, 3)).toEqual([
			{ date: "2026-12-01", visitors: 3, pageviews: 5 },
			{ date: "2026-12-02", visitors: 0, pageviews: 0 },
			{ date: "2026-12-03", visitors: 0, pageviews: 2 },
		]);
		expect(bodyOf(calls[0]?.init)).toMatchObject({ dimensions: ["time:day"] });
	});

	it("turns monthly rows into one point per month", async () => {
		const { source: s } = source(() => ({ results: [{ dimensions: ["2026-12-01"], metrics: [7, 9] }] }));
		const { interval, points } = await timeseries(s, "12mo");
		expect(interval).toBe("time:month");
		expect(points).toHaveLength(12);
		expect(points.at(0)).toEqual({ date: "2026-01-01", visitors: 0, pageviews: 0 });
		expect(points.at(-1)).toEqual({ date: "2026-12-01", visitors: 7, pageviews: 9 });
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
