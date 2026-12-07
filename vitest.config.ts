import { defineConfig } from "vitest/config";

import { browserTracker } from "./build/browser-tracker.ts";

export default defineConfig({
	plugins: [browserTracker()],
	test: {
		include: ["test/**/*.test.ts"],
		testTimeout: 30_000,
	},
});
