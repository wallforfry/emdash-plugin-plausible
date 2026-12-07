import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "rolldown";

export const BROWSER_TRACKER_ID = "virtual:plausible-browser-tracker";
const RESOLVED_ID = `\0${BROWSER_TRACKER_ID}`;
const ENTRY = fileURLToPath(new URL("../src/browser/main.ts", import.meta.url));
const TRACKER_PACKAGE = "@plausible-analytics/tracker";
export const LICENSES_FILE = "THIRD_PARTY_LICENSES.md";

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

/** The MIT licence requires its notice to travel with the copy bundled into `dist`. */
export async function licensesNotice(): Promise<string> {
	const packageDir = dirname(createRequire(import.meta.url).resolve(TRACKER_PACKAGE));
	const licence = await readFile(join(packageDir, "LICENSE.md"), "utf8");
	return `# Third-party licences\n\n\`dist/index.mjs\` bundles ${TRACKER_PACKAGE}.\n\n${licence}`;
}

/**
 * Exposes the bundled browser tracker as the default export of
 * `virtual:plausible-browser-tracker`, and writes its licence next to the
 * build output. Shared by tsdown and Vitest, so the tests import the same
 * bundle that ships.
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
		async generateBundle(this: { emitFile(file: { type: "asset"; fileName: string; source: string }): string }) {
			this.emitFile({ type: "asset", fileName: LICENSES_FILE, source: await licensesNotice() });
		},
	};
}
