import type { HttpAccess, KVAccess, LogAccess, SettingsAccess } from "emdash";

export function fakeSettings(values: Readonly<Record<string, unknown>>): SettingsAccess {
	const notUsed = () => Promise.reject(new Error("not used by the plugin"));
	return {
		get: <T>(key: string) => {
			return Promise.resolve((values[key] ?? null) as T | null);
		},
		getVersioned: notUsed,
		compareAndSet: notUsed,
		compareAndDelete: notUsed,
		set: notUsed,
		delete: notUsed,
		list: notUsed,
	};
}

export interface FakeKv {
	readonly kv: KVAccess;
	readonly store: Map<string, unknown>;
}

export function fakeKv(initial: Readonly<Record<string, unknown>> = {}): FakeKv {
	const notUsed = () => Promise.reject(new Error("not used by the plugin"));
	const store = new Map<string, unknown>(Object.entries(initial));
	const kv: KVAccess = {
		get: <T>(key: string) => Promise.resolve((store.get(key) ?? null) as T | null),
		set: (key, value) => {
			store.set(key, value);
			return Promise.resolve();
		},
		delete: (key) => Promise.resolve(store.delete(key)),
		list: () => Promise.resolve([...store].map(([key, value]) => ({ key, value }))),
		getVersioned: notUsed,
		compareAndSet: notUsed,
		compareAndDelete: notUsed,
	};
	return { kv, store };
}

export interface Call {
	readonly url: string;
	readonly init: RequestInit | undefined;
}

export interface FakeHttp {
	readonly http: HttpAccess;
	readonly calls: Call[];
}

export function fakeHttp(respond: (url: string) => Response | Error): FakeHttp {
	const calls: Call[] = [];
	const http: HttpAccess = {
		fetch: (url, init) => {
			calls.push({ url, init });
			const result = respond(url);
			return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
		},
	};
	return { http, calls };
}

export interface FakeLog {
	readonly log: LogAccess;
	readonly entries: { level: string; message: string }[];
}

export function fakeLog(): FakeLog {
	const entries: { level: string; message: string }[] = [];
	const record = (level: string) => (message: string) => {
		entries.push({ level, message });
	};
	return {
		log: { debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error") },
		entries,
	};
}

export function javascript(code: string): Response {
	return new Response(code, { headers: { "content-type": "application/javascript" } });
}
