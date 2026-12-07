import { describe, expect, it } from "vitest";

import type { PlausibleConfig } from "../src/settings.js";
import { EVENT_PATH, scriptUrl, trackerFragment } from "../src/tracker.js";

const BASE: PlausibleConfig = {
	domain: "example.com",
	host: "https://plausible.io",
	proxy: true,
	outboundLinks: false,
	fileDownloads: false,
	taggedEvents: false,
	hashRouting: false,
};

describe("scriptUrl", () => {
	it("uses the base script without extensions", () => {
		expect(scriptUrl(BASE)).toBe("https://plausible.io/js/script.js");
	});

	it("names every enabled extension", () => {
		const all = { ...BASE, outboundLinks: true, fileDownloads: true, taggedEvents: true, hashRouting: true };
		expect(scriptUrl(all)).toBe("https://plausible.io/js/script.file-downloads.hash.outbound-links.tagged-events.js");
	});

	it("follows the configured host", () => {
		expect(scriptUrl({ ...BASE, host: "https://stats.example.org", outboundLinks: true })).toBe(
			"https://stats.example.org/js/script.outbound-links.js",
		);
	});
});

describe("trackerFragment", () => {
	it("embeds the fetched code and points events at the relay", () => {
		expect(trackerFragment(BASE, "track()")).toEqual({
			kind: "inline-script",
			placement: "head",
			code: "track()",
			attributes: { "data-domain": "example.com", "data-api": EVENT_PATH },
			key: "plausible:tracker",
		});
	});

	it("loads the script from the Plausible host when no code is available", () => {
		expect(trackerFragment(BASE, null)).toEqual({
			kind: "external-script",
			placement: "head",
			src: "https://plausible.io/js/script.js",
			defer: true,
			attributes: { "data-domain": "example.com" },
			key: "plausible:tracker",
		});
	});
});
