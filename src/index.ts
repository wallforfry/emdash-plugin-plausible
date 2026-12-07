import type { PageFragmentHandler, PluginContext, PluginDescriptor, PluginRoute, ResolvedPlugin } from "emdash";
import { definePlugin } from "emdash";

import { name as PACKAGE, version as VERSION } from "../package.json";
import { AUDIENCE_PAGE, AUDIENCE_WIDGET, audience } from "./admin/route.js";
import { legacyCacheCleanup } from "./legacy-cache.js";
import { MAX_EVENT_BYTES, relayEvent } from "./relay.js";
import { formatIssue, loadConfig, type PlausibleConfig, settingsSchema } from "./settings.js";
import { EVENT_ROUTE, PLUGIN_ID, trackerFragment } from "./tracker.js";

/** Add to `plugins: []` of the `emdash()` integration in `astro.config.mjs`. */
export function plausiblePlugin(): PluginDescriptor {
	return {
		id: PLUGIN_ID,
		version: VERSION,
		format: "native",
		entrypoint: PACKAGE,
	};
}

async function readyConfig(ctx: PluginContext): Promise<PlausibleConfig | null> {
	const result = await loadConfig(ctx.settings);
	if (result.status === "invalid") {
		ctx.log.warn("Plausible settings are invalid, tracking is off", { issues: result.issues.map(formatIssue) });
	}
	return result.status === "ready" ? result.config : null;
}

function trackerInjector(): PageFragmentHandler {
	const clearLegacyCache = legacyCacheCleanup();
	return async (_event, ctx) => {
		await clearLegacyCache(ctx);
		const config = await readyConfig(ctx);
		return config ? trackerFragment(config) : null;
	};
}

const event: PluginRoute = {
	methods: ["POST"],
	public: true,
	request: { body: "text", maxBytes: MAX_EVENT_BYTES },
	response: "raw",
	handler: async (ctx) =>
		relayEvent(
			{ body: typeof ctx.input === "string" ? ctx.input : "", meta: ctx.requestMeta },
			{ config: await readyConfig(ctx), http: ctx.http, log: ctx.log },
		),
};

const admin: PluginRoute = {
	methods: ["POST"],
	permission: "plugins:read",
	handler: (ctx) => audience(ctx.input, ctx, Date.now()),
};

export function createPlugin(): ResolvedPlugin {
	return definePlugin({
		id: PLUGIN_ID,
		displayName: "Plausible Analytics",
		description: "Privacy-friendly audience measurement with Plausible, configured from the admin.",
		version: VERSION,
		// The relay and the Stats API call the Plausible host, a setting, so it cannot be listed in `allowedHosts`.
		capabilities: ["hooks.page-fragments:register", "network:request:unrestricted"],
		hooks: { "page:fragments": trackerInjector() },
		routes: { [EVENT_ROUTE]: event, admin },
		admin: {
			settingsSchema,
			pages: [{ path: AUDIENCE_PAGE, label: "Audience", icon: "chart-line" }],
			widgets: [{ id: AUDIENCE_WIDGET, title: "Audience", size: "half" }],
		},
	});
}

export { configSchema, DEFAULT_HOST, type PlausibleConfig, settingsSchema } from "./settings.js";
export { EVENT_PATH } from "./tracker.js";
