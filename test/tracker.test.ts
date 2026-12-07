import browserTracker from "virtual:plausible-browser-tracker";
import { describe, expect, it } from "vitest";

import type { PlausibleConfig } from "../src/settings.js";
import { EVENT_PATH, eventEndpoint, trackerFragment } from "../src/tracker.js";

const BASE: PlausibleConfig = {
	domain: "example.com",
	host: "https://stats.example.org",
	proxy: true,
	outboundLinks: false,
	fileDownloads: false,
	fileExtensions: [],
	formSubmissions: false,
	hashRouting: false,
	apiKey: null,
};

describe("eventEndpoint", () => {
	it("points at the relay when it is on", () => {
		expect(eventEndpoint(BASE)).toBe(EVENT_PATH);
	});

	it("points at the Plausible host when the relay is off", () => {
		expect(eventEndpoint({ ...BASE, proxy: false })).toBe("https://stats.example.org/api/event");
	});
});

describe("trackerFragment", () => {
	it("embeds the bundled tracker with every setting as an attribute", () => {
		const all = {
			...BASE,
			outboundLinks: true,
			fileDownloads: true,
			fileExtensions: ["pdf", "zip"],
			formSubmissions: true,
			hashRouting: true,
		};
		expect(trackerFragment(all)).toEqual({
			kind: "inline-script",
			placement: "head",
			code: browserTracker,
			attributes: {
				"data-domain": "example.com",
				"data-api": EVENT_PATH,
				"data-outbound-links": "true",
				"data-file-downloads": "true",
				"data-file-extensions": "pdf,zip",
				"data-form-submissions": "true",
				"data-hash-routing": "true",
			},
			key: "plausible:tracker",
		});
	});

	it("writes disabled options as false", () => {
		expect(trackerFragment(BASE)).toMatchObject({
			attributes: {
				"data-outbound-links": "false",
				"data-file-downloads": "false",
				"data-file-extensions": "",
				"data-form-submissions": "false",
				"data-hash-routing": "false",
			},
		});
	});
});
