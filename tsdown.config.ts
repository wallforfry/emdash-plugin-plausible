import { defineConfig } from "tsdown";

import { browserTracker } from "./build/browser-tracker.ts";

export default defineConfig({
	entry: ["src/index.ts"],
	format: "esm",
	platform: "node",
	dts: true,
	clean: true,
	plugins: [browserTracker()],
});
