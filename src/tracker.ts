import type { PageFragmentContribution } from "emdash";
import browserTracker from "virtual:plausible-browser-tracker";

import type { PlausibleConfig } from "./settings.js";

export const PLUGIN_ID = "plausible";

/** Mounted by EmDash under its plugin API prefix. */
export const EVENT_ROUTE = "event";
export const EVENT_PATH = `/_emdash/api/plugins/${PLUGIN_ID}/${EVENT_ROUTE}`;

const FRAGMENT_KEY = `${PLUGIN_ID}:tracker`;

/** Where the browser sends events: the relay, or the Plausible host itself. */
export function eventEndpoint(config: PlausibleConfig): string {
	return config.proxy ? EVENT_PATH : `${config.host}/api/event`;
}

/**
 * The bundled `@plausible-analytics/tracker` reads its settings from its own
 * element (`document.currentScript`), so the code is the same on every page.
 */
export function trackerFragment(config: PlausibleConfig): PageFragmentContribution {
	return {
		kind: "inline-script",
		placement: "head",
		code: browserTracker,
		attributes: {
			"data-domain": config.domain,
			"data-api": eventEndpoint(config),
			"data-outbound-links": String(config.outboundLinks),
			"data-file-downloads": String(config.fileDownloads),
			"data-file-extensions": config.fileExtensions.join(","),
			"data-form-submissions": String(config.formSubmissions),
			"data-hash-routing": String(config.hashRouting),
		},
		key: FRAGMENT_KEY,
	};
}
