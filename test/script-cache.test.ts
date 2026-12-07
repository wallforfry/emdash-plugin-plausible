import { describe, expect, it } from "vitest";

import { CACHE_TTL_MS, MAX_SCRIPT_BYTES, trackerScript } from "../src/script-cache.js";
import { fakeHttp, fakeKv, fakeLog, javascript } from "./fakes.js";

const URL_A = "https://plausible.io/js/script.js";
const URL_B = "https://plausible.io/js/script.outbound-links.js";
const T0 = 1_800_000_000_000;

describe("trackerScript", () => {
	it("downloads the script once, then serves it from the cache", async () => {
		const { kv } = fakeKv();
		const { http, calls } = fakeHttp(() => javascript("track()"));
		const source = { kv, http, log: fakeLog().log, now: () => T0 };

		expect(await trackerScript(source, URL_A)).toBe("track()");
		expect(await trackerScript(source, URL_A)).toBe("track()");
		expect(calls.map((call) => call.url)).toEqual([URL_A]);
	});

	it("downloads again once the copy is older than a day", async () => {
		const { kv } = fakeKv({ "tracker-script": { url: URL_A, code: "old()", fetchedAt: T0 } });
		const { http, calls } = fakeHttp(() => javascript("new()"));

		expect(await trackerScript({ kv, http, log: fakeLog().log, now: () => T0 + CACHE_TTL_MS - 1 }, URL_A)).toBe("old()");
		expect(await trackerScript({ kv, http, log: fakeLog().log, now: () => T0 + CACHE_TTL_MS }, URL_A)).toBe("new()");
		expect(calls).toHaveLength(1);
	});

	it("downloads again when the extensions change", async () => {
		const { kv } = fakeKv({ "tracker-script": { url: URL_A, code: "base()", fetchedAt: T0 } });
		const { http } = fakeHttp(() => javascript("outbound()"));
		expect(await trackerScript({ kv, http, log: fakeLog().log, now: () => T0 }, URL_B)).toBe("outbound()");
	});

	it("keeps serving a stale copy when the refresh fails", async () => {
		const { kv } = fakeKv({ "tracker-script": { url: URL_A, code: "old()", fetchedAt: T0 } });
		const { http } = fakeHttp(() => new Error("offline"));
		const { log, entries } = fakeLog();

		expect(await trackerScript({ kv, http, log, now: () => T0 + CACHE_TTL_MS }, URL_A)).toBe("old()");
		expect(entries).toEqual([{ level: "warn", message: "Could not fetch the Plausible script" }]);
	});

	it.each([
		["a network error", () => new Error("offline")],
		["an HTTP error", () => new Response("missing", { status: 404, headers: { "content-type": "text/javascript" } })],
		["an HTML page", () => new Response("<html></html>", { headers: { "content-type": "text/html" } })],
		["an empty script", () => javascript("")],
		["an oversized script", () => javascript("x".repeat(MAX_SCRIPT_BYTES + 1))],
	])("returns null after %s with nothing cached", async (_label, respond) => {
		const { kv, store } = fakeKv();
		const { http } = fakeHttp(respond);
		expect(await trackerScript({ kv, http, log: fakeLog().log, now: () => T0 }, URL_A)).toBeNull();
		expect(store.size).toBe(0);
	});

	it("ignores a cache entry of the wrong shape", async () => {
		const { kv } = fakeKv({ "tracker-script": "garbage" });
		const { http } = fakeHttp(() => javascript("track()"));
		expect(await trackerScript({ kv, http, log: fakeLog().log, now: () => T0 }, URL_A)).toBe("track()");
	});

	it("reports a missing network capability", async () => {
		const { kv } = fakeKv();
		const { log, entries } = fakeLog();
		expect(await trackerScript({ kv, http: undefined, log, now: () => T0 }, URL_A)).toBeNull();
		expect(entries.map((entry) => entry.level)).toEqual(["error"]);
	});
});
