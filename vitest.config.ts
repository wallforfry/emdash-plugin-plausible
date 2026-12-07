import { defineConfig } from "vitest/config";

import { browserTracker } from "./build/browser-tracker.ts";

export default defineConfig({
	plugins: [browserTracker()],
	test: {
		include: ["test/**/*.test.ts"],
		testTimeout: 30_000,
		// West of UTC, where a date read in the local zone falls on the day before.
		env: { TZ: "Pacific/Pago_Pago" },
	},
});
