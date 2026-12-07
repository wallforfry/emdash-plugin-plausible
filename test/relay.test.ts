import { describe, expect, it } from "vitest";

import { relayEvent } from "../src/relay.js";
import type { PlausibleConfig } from "../src/settings.js";
import { fakeHttp, fakeLog } from "./fakes.js";

const CONFIG: PlausibleConfig = {
	domain: "example.com",
	host: "https://stats.example.org",
	proxy: true,
	outboundLinks: true,
	fileDownloads: true,
	fileExtensions: [],
	formSubmissions: true,
	hashRouting: false,
	apiKey: null,
};

const EVENT = JSON.stringify({ n: "pageview", u: "https://example.com/", d: "example.com", r: null });
const META = { ip: "203.0.113.7", userAgent: "Mozilla/5.0 Test", referer: null, geo: null };

function accepted(): Response {
	return new Response("ok", { status: 202 });
}

describe("relayEvent", () => {
	it("forwards the event with the visitor's address and user agent", async () => {
		const { http, calls } = fakeHttp(accepted);
		const response = await relayEvent({ body: EVENT, meta: META }, { config: CONFIG, http, log: fakeLog().log });

		expect(response).toMatchObject({ status: 202, body: { kind: "text", value: "ok" } });
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toBe("https://stats.example.org/api/event");
		expect(calls[0]?.init).toMatchObject({
			method: "POST",
			body: EVENT,
			headers: {
				"Content-Type": "text/plain",
				"User-Agent": "Mozilla/5.0 Test",
				"X-Forwarded-For": "203.0.113.7",
				"X-Plausible-IP": "203.0.113.7",
			},
		});
	});

	it.each([
		["a form submission", { n: "Form: Submission", u: "https://example.com/contact", d: "example.com", r: null }],
		["an engagement", { n: "engagement", u: "https://example.com/", d: "example.com", sd: 80, e: 4200, v: 37 }],
	])("forwards %s from the tracker unchanged", async (_label, payload) => {
		const { http, calls } = fakeHttp(accepted);
		const body = JSON.stringify(payload);
		const response = await relayEvent({ body, meta: META }, { config: CONFIG, http, log: fakeLog().log });
		expect(response.status).toBe(202);
		expect(calls[0]?.init?.body).toBe(body);
	});

	it("forwards only the domain it checked when the body repeats the key", async () => {
		const { http, calls } = fakeHttp(accepted);
		const body = '{"n":"pageview","d":"other.example","d":"example.com"}';
		const response = await relayEvent({ body, meta: META }, { config: CONFIG, http, log: fakeLog().log });
		expect(response.status).toBe(202);
		expect(calls[0]?.init?.body).toBe('{"n":"pageview","d":"example.com"}');
	});

	it("omits headers for unknown visitor details", async () => {
		const { http, calls } = fakeHttp(accepted);
		const meta = { ...META, ip: null, userAgent: null };
		await relayEvent({ body: EVENT, meta }, { config: CONFIG, http, log: fakeLog().log });
		expect(calls[0]?.init?.headers).toEqual({ "Content-Type": "text/plain" });
	});

	it("passes Plausible's refusal through", async () => {
		const { http } = fakeHttp(() => new Response("invalid", { status: 400 }));
		const response = await relayEvent({ body: EVENT, meta: META }, { config: CONFIG, http, log: fakeLog().log });
		expect(response).toMatchObject({ status: 400, body: { value: "invalid" } });
	});

	it.each([
		["tracking is off", null],
		["the relay is off", { ...CONFIG, proxy: false }],
	])("answers 404 when %s", async (_label, config) => {
		const { http, calls } = fakeHttp(accepted);
		const response = await relayEvent({ body: EVENT, meta: META }, { config, http, log: fakeLog().log });
		expect(response.status).toBe(404);
		expect(calls).toEqual([]);
	});

	it.each([
		["another domain", JSON.stringify({ n: "pageview", d: "other.example" })],
		["a form submission for another domain", JSON.stringify({ n: "Form: Submission", d: "other.example" })],
		["no domain", JSON.stringify({ n: "pageview" })],
		["invalid JSON", "{"],
		["an empty body", ""],
	])("refuses an event with %s", async (_label, body) => {
		const { http, calls } = fakeHttp(accepted);
		const response = await relayEvent({ body, meta: META }, { config: CONFIG, http, log: fakeLog().log });
		expect(response.status).toBe(400);
		expect(calls).toEqual([]);
	});

	it("answers 502 when Plausible cannot be reached", async () => {
		const { http } = fakeHttp(() => new Error("timeout"));
		const { log, entries } = fakeLog();
		const response = await relayEvent({ body: EVENT, meta: META }, { config: CONFIG, http, log });
		expect(response.status).toBe(502);
		expect(entries.map((entry) => entry.level)).toEqual(["warn"]);
	});

	it("answers 502 without the network capability", async () => {
		const response = await relayEvent({ body: EVENT, meta: META }, { config: CONFIG, http: undefined, log: fakeLog().log });
		expect(response.status).toBe(502);
	});
});
