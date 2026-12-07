import { describe, expect, it } from "vitest";

import { DEFAULT_HOST, loadConfig } from "../src/settings.js";
import { fakeSettings } from "./fakes.js";

describe("loadConfig", () => {
	it.each([{}, { domain: "" }, { domain: "   " }])("is disabled without a domain (%o)", async (values) => {
		expect(await loadConfig(fakeSettings(values))).toEqual({ status: "disabled" });
	});

	it("applies the schema defaults to settings never saved", async () => {
		expect(await loadConfig(fakeSettings({ domain: "example.com" }))).toEqual({
			status: "ready",
			config: {
				domain: "example.com",
				host: DEFAULT_HOST,
				proxy: true,
				outboundLinks: true,
				fileDownloads: true,
				fileExtensions: [],
				formSubmissions: false,
				hashRouting: false,
				apiKey: null,
			},
		});
	});

	it("keeps saved values over defaults", async () => {
		const result = await loadConfig(fakeSettings({ domain: "example.com", proxy: false, formSubmissions: true }));
		expect(result).toMatchObject({ status: "ready", config: { proxy: false, formSubmissions: true } });
	});

	it("normalizes a list of domains", async () => {
		const result = await loadConfig(fakeSettings({ domain: " Example.com, , blog.example.com " }));
		expect(result).toMatchObject({ status: "ready", config: { domain: "example.com,blog.example.com" } });
	});

	it("normalizes a list of file extensions", async () => {
		const result = await loadConfig(fakeSettings({ domain: "example.com", fileExtensions: " .PDF, zip,, epub " }));
		expect(result).toMatchObject({ status: "ready", config: { fileExtensions: ["pdf", "zip", "epub"] } });
	});

	it("reduces a self-hosted address to its origin", async () => {
		const result = await loadConfig(fakeSettings({ domain: "example.com", host: "https://stats.example.org/" }));
		expect(result).toMatchObject({ status: "ready", config: { host: "https://stats.example.org" } });
	});

	it.each([
		{ domain: "https://example.com" },
		{ domain: 'example.com" onload="alert(1)' },
		{ domain: "example.com", host: "ftp://stats.example.org" },
		{ domain: "example.com", host: "https://stats.example.org/plausible" },
		{ domain: "example.com", host: "not a url" },
		{ domain: "example.com", proxy: "yes" },
		{ domain: "example.com", formSubmissions: "on" },
		{ domain: "example.com", fileExtensions: "*.pdf" },
		{ domain: "example.com", fileExtensions: "tar.gz" },
	])("reports invalid settings (%o)", async (values) => {
		const result = await loadConfig(fakeSettings(values));
		expect(result.status).toBe("invalid");
	});
});
