import { describe, expect, it } from "vitest";

import { bucketDates, isPeriod, periodRanges } from "../src/stats/period.js";

const TODAY = "2026-12-07";

describe("periodRanges", () => {
	it("compares the last 7 days with the 7 before", () => {
		expect(periodRanges("7d", TODAY)).toEqual({
			current: ["2026-12-01", "2026-12-07"],
			previous: ["2026-11-24", "2026-11-30"],
			interval: "time:day",
		});
	});

	it("compares the last 30 days with the 30 before", () => {
		expect(periodRanges("30d", TODAY)).toEqual({
			current: ["2026-11-08", "2026-12-07"],
			previous: ["2026-10-09", "2026-11-07"],
			interval: "time:day",
		});
	});

	it("counts the current month as the 12th, by month", () => {
		expect(periodRanges("12mo", TODAY)).toEqual({
			current: ["2026-01-01", "2026-12-07"],
			previous: ["2025-01-01", "2025-12-07"],
			interval: "time:month",
		});
	});

	it("ends the previous 12 months on the last day of a shorter month", () => {
		expect(periodRanges("12mo", "2028-02-29").previous).toEqual(["2026-03-01", "2027-02-28"]);
	});

	it("crosses a year boundary", () => {
		expect(periodRanges("7d", "2027-01-03").current).toEqual(["2026-12-28", "2027-01-03"]);
	});
});

describe("bucketDates", () => {
	it("lists each day of the range", () => {
		expect(bucketDates(periodRanges("7d", "2027-01-03"))).toEqual([
			"2026-12-28",
			"2026-12-29",
			"2026-12-30",
			"2026-12-31",
			"2027-01-01",
			"2027-01-02",
			"2027-01-03",
		]);
	});

	it("lists the first day of each month", () => {
		expect(bucketDates(periodRanges("12mo", "2026-03-15"))).toEqual([
			"2025-04-01", "2025-05-01", "2025-06-01", "2025-07-01", "2025-08-01", "2025-09-01",
			"2025-10-01", "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01", "2026-03-01",
		]);
	});
});

describe("isPeriod", () => {
	it.each(["7d", "30d", "12mo"])("accepts %s", (value) => {
		expect(isPeriod(value)).toBe(true);
	});

	it.each(["day", "", 7, null])("rejects %o", (value) => {
		expect(isPeriod(value)).toBe(false);
	});
});
