import type { PageFragmentContribution } from "emdash";

import type { PlausibleConfig } from "./settings.js";

export const PLUGIN_ID = "plausible";

/** Mounted by EmDash under its plugin API prefix. */
export const EVENT_ROUTE = "event";
export const EVENT_PATH = `/_emdash/api/plugins/${PLUGIN_ID}/${EVENT_ROUTE}`;

const FRAGMENT_KEY = `${PLUGIN_ID}:tracker`;

/** Plausible serves each combination of extensions as `script.<ext>.<ext>.js`. */
export function scriptUrl(config: PlausibleConfig): string {
	const extensions = [
		config.fileDownloads && "file-downloads",
		config.hashRouting && "hash",
		config.outboundLinks && "outbound-links",
		config.taggedEvents && "tagged-events",
	].filter((extension) => extension !== false);
	return `${config.host}/js/${["script", ...extensions].join(".")}.js`;
}

/**
 * The script reads its settings from its own element (`document.currentScript`),
 * which inline scripts have too.
 */
export function trackerFragment(config: PlausibleConfig, inlineCode: string | null): PageFragmentContribution {
	if (inlineCode === null) {
		return {
			kind: "external-script",
			placement: "head",
			src: scriptUrl(config),
			defer: true,
			attributes: { "data-domain": config.domain },
			key: FRAGMENT_KEY,
		};
	}
	return {
		kind: "inline-script",
		placement: "head",
		code: inlineCode,
		attributes: { "data-domain": config.domain, "data-api": EVENT_PATH },
		key: FRAGMENT_KEY,
	};
}
