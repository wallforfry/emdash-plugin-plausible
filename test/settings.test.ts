import { describe, expect, it } from "vitest";

import { DEFAULT_HOST, loadConfig, loadStatsKey } from "../src/settings.js";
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

	it.each([
		["https://ana-amorim.com/", "ana-amorim.com"],
		["HTTP://Example.com", "example.com"],
		["https://example.com/blog/?ref=x#top", "example.com"],
		[" https://example.com/ , blog.example.com/ ", "example.com,blog.example.com"],
	])("reduces a pasted address to its domain (%s)", async (domain, expected) => {
		const result = await loadConfig(fakeSettings({ domain }));
		expect(result).toMatchObject({ status: "ready", config: { domain: expected } });
	});

	it("names the setting and the entry it rejects", async () => {
		const result = await loadConfig(fakeSettings({ domain: "example.com, pas un domaine", fileExtensions: "*.pdf" }));
		expect(result).toEqual({
			status: "invalid",
			issues: [
				{ setting: "Site domain", message: '"pas un domaine" is not a domain name' },
				{ setting: "Downloaded file types", message: '"*.pdf" is not a file extension' },
			],
		});
	});

	it("names the host setting", async () => {
		const result = await loadConfig(fakeSettings({ domain: "example.com", host: "ftp://stats.example.org" }));
		expect(result).toEqual({
			status: "invalid",
			issues: [{ setting: "Plausible host", message: "Not an http or https address" }],
		});
	});

	it("normalizes a list of file extensions", async () => {
		const result = await loadConfig(fakeSettings({ domain: "example.com", fileExtensions: " .PDF, zip,, epub " }));
		expect(result).toMatchObject({ status: "ready", config: { fileExtensions: ["pdf", "zip", "epub"] } });
	});

	it.each(["https://stats.example.org/", " https://stats.example.org "])(
		"reduces a self-hosted address to its origin (%o)",
		async (host) => {
			const result = await loadConfig(fakeSettings({ domain: "example.com", host }));
			expect(result).toMatchObject({ status: "ready", config: { host: "https://stats.example.org" } });
		},
	);

	it.each([
		{ domain: "pas un domaine" },
		{ domain: "https://" },
		{ domain: "example.com:8080" },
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

	it("keeps tracking when the Stats API key cannot be decrypted", async () => {
		const result = await loadConfig(fakeSettings({ domain: "example.com", apiKey: "key-123" }, ["apiKey"]));
		expect(result).toMatchObject({ status: "ready", config: { domain: "example.com" } });
	});
});

describe("loadStatsKey", () => {
	it.each([{}, { apiKey: "" }, { apiKey: "   " }, { apiKey: 42 }])("reports a missing key (%o)", async (values) => {
		expect(await loadStatsKey(fakeSettings(values))).toEqual({ status: "missing" });
	});

	it("trims the saved key", async () => {
		expect(await loadStatsKey(fakeSettings({ apiKey: " key-123 " }))).toEqual({ status: "ready", key: "key-123" });
	});

	it("reports a key EmDash can no longer decrypt", async () => {
		expect(await loadStatsKey(fakeSettings({ apiKey: "key-123" }, ["apiKey"]))).toEqual({ status: "unreadable" });
	});

	it("lets other failures through", async () => {
		const settings = { ...fakeSettings({}), get: () => Promise.reject(new Error("database down")) };
		await expect(loadStatsKey(settings)).rejects.toThrow("database down");
	});
});
