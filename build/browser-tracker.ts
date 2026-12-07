import { fileURLToPath } from "node:url";

import { build } from "rolldown";

export const BROWSER_TRACKER_ID = "virtual:plausible-browser-tracker";
const RESOLVED_ID = `\0${BROWSER_TRACKER_ID}`;
const ENTRY = fileURLToPath(new URL("../src/browser/main.ts", import.meta.url));

/** Minified IIFE of the browser entry, so the server can write it inline. */
async function bundle(): Promise<string> {
	const { output } = await build({
		input: ENTRY,
		platform: "browser",
		write: false,
		output: { format: "iife", minify: true },
	});
	const [chunk] = output;
	return chunk.code;
}

/**
 * Exposes the bundled browser tracker as the default export of
 * `virtual:plausible-browser-tracker`. Shared by tsdown and Vitest, so the
 * tests run the same code that ships.
 */
export function browserTracker() {
	return {
		name: "plausible-browser-tracker",
		resolveId(id: string) {
			return id === BROWSER_TRACKER_ID ? RESOLVED_ID : null;
		},
		async load(this: { addWatchFile(id: string): void }, id: string) {
			if (id !== RESOLVED_ID) return null;
			this.addWatchFile(ENTRY);
			return `export default ${JSON.stringify(await bundle())};`;
		},
	};
}
