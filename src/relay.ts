import { z } from "astro/zod";
import type { HttpAccess, LogAccess, RouteContext } from "emdash";
import { pluginResponse, type PluginResponse } from "emdash/plugin";

import type { PlausibleConfig } from "./settings.js";

export const RELAY_TIMEOUT_MS = 5000;
/** Plausible events are a few hundred bytes. */
export const MAX_EVENT_BYTES = 8 * 1024;

/** Only the field the relay checks; Plausible validates the rest. */
const eventSchema = z.object({ d: z.string() });

type RequestMeta = RouteContext["requestMeta"];

export interface RelayRequest {
	readonly body: string;
	readonly meta: RequestMeta;
}

export interface RelayContext {
	readonly config: PlausibleConfig | null;
	readonly http: HttpAccess | undefined;
	readonly log: LogAccess;
}

function text(status: number, value: string): PluginResponse {
	return pluginResponse({
		status,
		headers: { "content-type": "text/plain; charset=utf-8" },
		body: { kind: "text", value },
	});
}

interface ParsedEvent {
	readonly domain: string;
	/** Re-serialized, so Plausible reads the very `d` the relay checked, even if the body repeats the key. */
	readonly body: string;
}

function parseEvent(body: string): ParsedEvent | null {
	try {
		const value: unknown = JSON.parse(body);
		const parsed = eventSchema.safeParse(value);
		return parsed.success ? { domain: parsed.data.d, body: JSON.stringify(value) } : null;
	} catch {
		return null;
	}
}

/**
 * Forwards one tracker event to Plausible with the visitor's address and user
 * agent, which Plausible needs to count unique visitors. Events for another
 * domain are refused, so the route cannot be used to feed other sites.
 */
export async function relayEvent(request: RelayRequest, context: RelayContext): Promise<PluginResponse> {
	const { config, http, log } = context;
	if (!config?.proxy) return text(404, "not found");
	const event = parseEvent(request.body);
	if (event?.domain !== config.domain) return text(400, "unknown domain");
	if (!http) {
		log.error("The network capability is missing: events cannot be relayed");
		return text(502, "relay unavailable");
	}

	const headers: Record<string, string> = { "Content-Type": "text/plain" };
	if (request.meta.userAgent) headers["User-Agent"] = request.meta.userAgent;
	if (request.meta.ip) {
		headers["X-Forwarded-For"] = request.meta.ip;
		// Plausible CE reads this header first: a Cloudflare proxy in front of it
		// overwrites the forwarded address with the relaying server's.
		headers["X-Plausible-IP"] = request.meta.ip;
	}

	try {
		const upstream = await http.fetch(`${config.host}/api/event`, {
			method: "POST",
			headers,
			body: event.body,
			signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
		});
		return text(upstream.status, await upstream.text());
	} catch (error) {
		log.warn("Could not relay the event to Plausible", {
			host: config.host,
			error: error instanceof Error ? error.message : String(error),
		});
		return text(502, "relay failed");
	}
}
