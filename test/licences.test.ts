import { describe, expect, it } from "vitest";

import { licensesNotice } from "../build/browser-tracker.js";

describe("third-party licences", () => {
	it("carries the MIT notice of the bundled tracker", async () => {
		const notice = await licensesNotice();
		expect(notice).toContain("@plausible-analytics/tracker");
		expect(notice).toContain("Copyright 2020 Plausible Insights");
		expect(notice).toContain("MIT License");
	});
});
