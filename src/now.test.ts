import assert from "node:assert/strict";
import { test } from "node:test";
import { formatClockTime, isNowQuery } from "./now.ts";

test("n, no, now (any case) are @now queries; others are not", () => {
	for (const q of ["n", "no", "now", "Now", " NO "]) assert.equal(isNowQuery(q), true, q);
	for (const q of ["", "nov", "next", "today", "nowx"]) assert.equal(isNowQuery(q), false, q);
});

test("formatClockTime uses an injected clock, rounds down, no seconds", () => {
	const at = (h: number, m: number, s = 0) => formatClockTime(new Date(2026, 2, 3, h, m, s));
	assert.equal(at(15, 5, 59), "3:05pm");
	assert.equal(at(15, 0), "3pm");
	assert.equal(at(0, 0), "12am");
	assert.equal(at(12, 30), "12:30pm");
	assert.equal(at(9, 9), "9:09am");
});

import { zoneOffsetMinutes, zoneSuffix } from "./now.ts";

const NY = "America/New_York";
test("zoneOffsetMinutes follows DST", () => {
	assert.equal(zoneOffsetMinutes(NY, new Date("2026-01-15T12:00:00Z")), -300);
	assert.equal(zoneOffsetMinutes(NY, new Date("2026-07-15T12:00:00Z")), -240);
});

test("no suffix at home, same zone, or same offset", () => {
	const d = new Date("2026-01-15T20:05:00Z");
	assert.equal(zoneSuffix(d, NY, NY), "");
	assert.equal(zoneSuffix(d, NY, "America/Toronto"), "");
	// Same offset right now, different zone: Bogota is UTC-5 year round, New York in winter.
	assert.equal(zoneSuffix(d, NY, "America/Bogota"), "");
});

test("suffix when away; GMT+n fallback; DST edge", () => {
	assert.equal(zoneSuffix(new Date("2026-01-15T20:05:00Z"), NY, "America/Los_Angeles"), " PST");
	assert.match(zoneSuffix(new Date("2026-01-15T20:05:00Z"), NY, "Europe/Paris"), /^ (CET|GMT\+1)$/);
	// Summer: Bogota (-5) is no longer New York's offset (-4).
	assert.equal(zoneSuffix(new Date("2026-07-15T20:05:00Z"), NY, "America/Bogota"), " GMT-5");
	// US DST began 2026-03-08: NY at 07:00Z, LA at 10:00Z; the label flips with it.
	assert.equal(zoneSuffix(new Date("2026-03-08T09:59:00Z"), NY, "America/Los_Angeles"), " PST");
	assert.equal(zoneSuffix(new Date("2026-03-08T10:00:00Z"), NY, "America/Los_Angeles"), " PDT");
	// Invalid zone never throws.
	assert.equal(zoneSuffix(new Date(), NY, "Not/AZone"), "");
});
