import type { PageFragmentHandler, PluginContext, PluginDescriptor, PluginRoute, ResolvedPlugin } from "emdash";
import { definePlugin } from "emdash";

import { name as PACKAGE, version as VERSION } from "../package.json";
import { MAX_EVENT_BYTES, relayEvent } from "./relay.js";
import { trackerScript } from "./script-cache.js";
import { loadConfig, type PlausibleConfig, settingsSchema } from "./settings.js";
import { EVENT_ROUTE, PLUGIN_ID, scriptUrl, trackerFragment } from "./tracker.js";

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
	if (result.status === "invalid") ctx.log.warn("Plausible settings are invalid, tracking is off", { issues: result.issues });
	return result.status === "ready" ? result.config : null;
}

const injectTracker: PageFragmentHandler = async (_event, ctx) => {
	const config = await readyConfig(ctx);
	if (!config) return null;
	const inline = config.proxy ? await trackerScript(ctx, scriptUrl(config)) : null;
	return trackerFragment(config, inline);
};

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

export function createPlugin(): ResolvedPlugin {
	return definePlugin({
		id: PLUGIN_ID,
		displayName: "Plausible Analytics",
		description: "Privacy-friendly audience measurement with Plausible, configured from the admin.",
		version: VERSION,
		// The Plausible host is a setting, so it cannot be listed in `allowedHosts`.
		capabilities: ["hooks.page-fragments:register", "network:request:unrestricted"],
		hooks: { "page:fragments": injectTracker },
		routes: { [EVENT_ROUTE]: event },
		admin: { settingsSchema },
	});
}

export { configSchema, DEFAULT_HOST, type PlausibleConfig, settingsSchema } from "./settings.js";
export { EVENT_PATH, scriptUrl } from "./tracker.js";
