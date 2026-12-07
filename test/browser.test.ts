import { init } from "@plausible-analytics/tracker";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@plausible-analytics/tracker", () => ({ init: vi.fn() }));

class FakeScript {
	constructor(readonly dataset: Readonly<Record<string, string>>) {}
}

/** Runs the browser entry as the page would, with `dataset` on its script element. */
async function run(currentScript: unknown): Promise<void> {
	vi.stubGlobal("HTMLScriptElement", FakeScript);
	vi.stubGlobal("document", { currentScript });
	await import("../src/browser/main.js");
}

describe("browser entry", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.mocked(init).mockClear();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("starts the tracker with the settings written on its element", async () => {
		await run(
			new FakeScript({
				domain: "example.com",
				api: "/_emdash/api/plugins/plausible/event",
				outboundLinks: "true",
				fileDownloads: "false",
				formSubmissions: "true",
				hashRouting: "false",
			}),
		);
		expect(init).toHaveBeenCalledExactlyOnceWith({
			domain: "example.com",
			endpoint: "/_emdash/api/plugins/plausible/event",
			outboundLinks: true,
			fileDownloads: false,
			formSubmissions: true,
			hashBasedRouting: false,
		});
	});

	it.each([
		["no script element", null],
		["no domain", new FakeScript({ api: "/event" })],
		["no endpoint", new FakeScript({ domain: "example.com" })],
	])("does nothing with %s", async (_label, script) => {
		await run(script);
		expect(init).not.toHaveBeenCalled();
	});
});
