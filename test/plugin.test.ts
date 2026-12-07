import type { PluginContext } from "emdash";
import { describe, expect, it } from "vitest";

import { createPlugin, EVENT_PATH, plausiblePlugin } from "../src/index.js";
import { LEGACY_CACHE_KEY } from "../src/legacy-cache.js";
import { type FakeKv, fakeHttp, fakeKv, fakeLog, fakeSettings } from "./fakes.js";

const PAGE = {
	url: "https://example.com/",
	path: "/",
	locale: null,
	kind: "custom" as const,
	pageType: "home",
	title: null,
	description: null,
	canonical: null,
	image: null,
};

function context(settings: Readonly<Record<string, unknown>>, store: FakeKv = fakeKv()): PluginContext {
	return {
		plugin: { id: "plausible", version: "0.0.0" },
		storage: {},
		kv: store.kv,
		settings: fakeSettings(settings),
		http: fakeHttp(() => new Error("the tracker is not fetched")).http,
		log: fakeLog().log,
		site: { name: "Example", url: "https://example.com", locale: "en" },
		url: (path) => `https://example.com${path}`,
	};
}

async function fragments(settings: Readonly<Record<string, unknown>>, store?: FakeKv) {
	const hook = createPlugin().hooks["page:fragments"];
	if (!hook) throw new Error("page:fragments is not registered");
	return hook.handler({ page: PAGE }, context(settings, store));
}

describe("page:fragments", () => {
	it("removes the 0.1.0 script cache on the first render", async () => {
		const store = fakeKv({ [LEGACY_CACHE_KEY]: { code: "track()" } });
		await fragments({}, store);
		expect(store.store.has(LEGACY_CACHE_KEY)).toBe(false);
	});

	it("adds nothing until a domain is set", async () => {
		expect(await fragments({})).toBeNull();
	});

	it("adds nothing when the settings are invalid", async () => {
		expect(await fragments({ domain: "not a domain" })).toBeNull();
	});

	it("embeds the tracker and points events at the relay by default", async () => {
		expect(await fragments({ domain: "example.com" })).toMatchObject({
			kind: "inline-script",
			attributes: { "data-domain": "example.com", "data-api": EVENT_PATH, "data-form-submissions": "false" },
		});
	});

	it("sends events to the Plausible host when the relay is off", async () => {
		expect(await fragments({ domain: "example.com", proxy: false, formSubmissions: true })).toMatchObject({
			kind: "inline-script",
			attributes: { "data-api": "https://plausible.io/api/event", "data-form-submissions": "true" },
		});
	});
});

describe("plugin declaration", () => {
	it("keeps the descriptor and the definition in line", () => {
		const descriptor = plausiblePlugin();
		const plugin = createPlugin();
		expect([plugin.id, plugin.version]).toEqual([descriptor.id, descriptor.version]);
		expect(descriptor.format).toBe("native");
	});

	it("requests only the capabilities it needs", () => {
		// definePlugin adds network:request, implied by network:request:unrestricted.
		expect([...createPlugin().capabilities].sort()).toEqual([
			"hooks.page-fragments:register",
			"network:request",
			"network:request:unrestricted",
		]);
	});

	it("exposes the relay publicly and the admin route to readers only", () => {
		const { routes } = createPlugin();
		expect(Object.keys(routes)).toEqual(["event", "admin"]);
		expect(routes.admin).toMatchObject({ methods: ["POST"], permission: "plugins:read" });
		expect(routes.admin?.public).toBeUndefined();
		expect(routes.event).toMatchObject({ methods: ["POST"], public: true, response: "raw", request: { body: "text" } });
	});

	it("generates the settings form", () => {
		expect(Object.keys(createPlugin().admin.settingsSchema ?? {})).toEqual([
			"domain",
			"host",
			"proxy",
			"outboundLinks",
			"fileDownloads",
			"fileExtensions",
			"formSubmissions",
			"hashRouting",
			"apiKey",
		]);
	});
});

describe("admin surfaces", () => {
	it("declares the Audience page and the dashboard widget", () => {
		const { admin } = createPlugin();
		expect(admin.pages).toEqual([{ path: "/", label: "Audience", icon: "chart-line" }]);
		expect(admin.widgets).toEqual([{ id: "audience", title: "Audience", size: "half" }]);
		expect(admin.entry).toBeUndefined();
	});

	it("keeps the API key write-only in the settings form", () => {
		expect(createPlugin().admin.settingsSchema?.apiKey?.type).toBe("secret");
	});
});
