import type { PluginContext } from "emdash";
import { describe, expect, it } from "vitest";

import { createPlugin, EVENT_PATH, plausiblePlugin } from "../src/index.js";
import { fakeHttp, fakeKv, fakeLog, fakeSettings, javascript } from "./fakes.js";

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

function context(settings: Readonly<Record<string, unknown>>, respond: () => Response | Error = () => javascript("track()")): PluginContext {
	return {
		plugin: { id: "plausible", version: "0.0.0" },
		storage: {},
		kv: fakeKv().kv,
		settings: fakeSettings(settings),
		http: fakeHttp(respond).http,
		log: fakeLog().log,
		site: { name: "Example", url: "https://example.com", locale: "en" },
		url: (path) => `https://example.com${path}`,
	};
}

async function fragments(settings: Readonly<Record<string, unknown>>, respond?: () => Response | Error) {
	const hook = createPlugin().hooks["page:fragments"];
	if (!hook) throw new Error("page:fragments is not registered");
	return hook.handler({ page: PAGE }, context(settings, respond));
}

describe("page:fragments", () => {
	it("adds nothing until a domain is set", async () => {
		expect(await fragments({})).toBeNull();
	});

	it("adds nothing when the settings are invalid", async () => {
		expect(await fragments({ domain: "not a domain" })).toBeNull();
	});

	it("embeds the tracker by default", async () => {
		expect(await fragments({ domain: "example.com" })).toMatchObject({
			kind: "inline-script",
			code: "track()",
			attributes: { "data-domain": "example.com", "data-api": EVENT_PATH },
		});
	});

	it("falls back to the external script when the download fails", async () => {
		expect(await fragments({ domain: "example.com" }, () => new Error("offline"))).toMatchObject({
			kind: "external-script",
			src: "https://plausible.io/js/script.file-downloads.outbound-links.js",
		});
	});

	it("loads the script from Plausible when the relay is off", async () => {
		expect(await fragments({ domain: "example.com", proxy: false })).toMatchObject({ kind: "external-script" });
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

	it("exposes the relay as the only route, public and raw", () => {
		const { routes } = createPlugin();
		expect(Object.keys(routes)).toEqual(["event"]);
		expect(routes.event).toMatchObject({ methods: ["POST"], public: true, response: "raw", request: { body: "text" } });
	});

	it("generates the settings form", () => {
		expect(Object.keys(createPlugin().admin.settingsSchema ?? {})).toEqual([
			"domain",
			"host",
			"proxy",
			"outboundLinks",
			"fileDownloads",
			"taggedEvents",
			"hashRouting",
		]);
	});
});
