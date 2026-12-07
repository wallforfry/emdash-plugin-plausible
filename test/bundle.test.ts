// @vitest-environment happy-dom
// @vitest-environment-options { "url": "https://example.com/contact" }
import { z } from "astro/zod";
import browserTracker from "virtual:plausible-browser-tracker";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlausibleConfig } from "../src/settings.js";
import { trackerFragment } from "../src/tracker.js";

const CONFIG: PlausibleConfig = {
	domain: "example.com",
	host: "https://plausible.io",
	proxy: true,
	outboundLinks: false,
	fileDownloads: false,
	fileExtensions: [],
	formSubmissions: true,
	hashRouting: false,
	apiKey: null,
};

/**
 * Runs the shipped IIFE as the page would, from an inline script carrying the
 * fragment's attributes. The tracker's listeners stay on the shared document,
 * so a file runs it once.
 */
function runInPage(config: PlausibleConfig): ReturnType<typeof vi.fn> {
	const fragment = trackerFragment(config);
	if (fragment.kind !== "inline-script") throw new Error(`Unexpected fragment ${fragment.kind}`);
	const script = document.createElement("script");
	Object.entries(fragment.attributes ?? {}).forEach(([name, value]) => {
		script.setAttribute(name, value);
	});
	document.head.append(script);
	const sent = vi.fn(() => Promise.resolve(new Response("ok", { status: 202 })));
	vi.stubGlobal("fetch", sent);
	Object.defineProperty(document, "currentScript", { value: script, configurable: true });
	// happy-dom reports `navigator.webdriver`, and the tracker drops every event from automated browsers.
	Object.defineProperty(navigator, "webdriver", { value: false, configurable: true });
	try {
		// Indirect eval runs the code in the global scope, like an inline <script>.
		(0, eval)(fragment.code);
	} finally {
		Reflect.deleteProperty(document, "currentScript");
	}
	return sent;
}

const sentEvent = z.tuple([z.string(), z.object({ body: z.string() })]).transform(([url, init]) => ({
	url,
	body: z.record(z.string(), z.unknown()).parse(JSON.parse(init.body)),
}));

function events(sent: ReturnType<typeof vi.fn>) {
	return sent.mock.calls.map((call) => sentEvent.parse(call));
}

function submitForm(): void {
	const form = document.createElement("form");
	document.body.append(form);
	form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

describe("shipped tracker", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		document.head.innerHTML = "";
		document.body.innerHTML = "";
	});

	it("is a self-contained script, not a module", () => {
		expect(browserTracker).not.toMatch(/\bimport\b|\bexport\b/);
	});

	it("sends a page view and a form submission to the relay with the site domain", () => {
		const sent = runInPage(CONFIG);
		submitForm();
		expect(events(sent).map(({ url, body }) => [url, body.n, body.d])).toEqual([
			["/_emdash/api/plugins/plausible/event", "pageview", "example.com"],
			["/_emdash/api/plugins/plausible/event", "Form: Submission", "example.com"],
		]);
	});
});
