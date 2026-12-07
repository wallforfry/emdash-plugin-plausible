import { describe, expect, it, vi } from "vitest";

import { LEGACY_CACHE_KEY, legacyCacheCleanup } from "../src/legacy-cache.js";
import { fakeKv, fakeLog } from "./fakes.js";

describe("legacyCacheCleanup", () => {
	it("deletes the 0.1.0 script cache and keeps other keys", async () => {
		const { kv, store } = fakeKv({ [LEGACY_CACHE_KEY]: { code: "track()" }, other: 1 });
		await legacyCacheCleanup()({ kv, log: fakeLog().log });
		expect([...store.keys()]).toEqual(["other"]);
	});

	it("deletes once per plugin instance", async () => {
		const { kv } = fakeKv();
		const remove = vi.spyOn(kv, "delete");
		const clear = legacyCacheCleanup();
		await clear({ kv, log: fakeLog().log });
		await clear({ kv, log: fakeLog().log });
		expect(remove).toHaveBeenCalledOnce();
	});

	it("logs a failed delete and retries on the next call", async () => {
		const { kv } = fakeKv();
		const remove = vi.spyOn(kv, "delete").mockRejectedValueOnce(new Error("storage down"));
		const { log, entries } = fakeLog();
		const clear = legacyCacheCleanup();
		await clear({ kv, log });
		await clear({ kv, log });
		expect(entries.map((entry) => entry.level)).toEqual(["warn"]);
		expect(remove).toHaveBeenCalledTimes(2);
	});
});
