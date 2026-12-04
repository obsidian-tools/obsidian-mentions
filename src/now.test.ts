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
