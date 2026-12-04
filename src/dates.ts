import { moment as obsidianMoment } from "obsidian";
import type MomentStatic from "moment";
import type { Moment } from "moment";
import { isNowQuery } from "./now";

// SAFETY: Obsidian re-exports the real callable moment function at runtime;
// its d.ts types `moment` as a namespace import, which loses its call signature.
export const moment = obsidianMoment as unknown as typeof MomentStatic;

export interface DateMatch {
	/** Label shown in the menu, e.g. "Next Tuesday 3pm". */
	label: string;
	date: Moment;
	/** Time-of-day text appended after the link, e.g. "3pm". */
	time?: string;
	/** `@now`: date and time are taken from the clock when the item is picked. */
	now?: boolean;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const KEYWORDS: Array<[string, number]> = [
	["today", 0],
	["tomorrow", 1],
	["yesterday", -1],
];
const UNITS: Record<string, "days" | "weeks" | "months" | "years"> = {
	d: "days", day: "days", days: "days",
	w: "weeks", wk: "weeks", wks: "weeks", week: "weeks", weeks: "weeks",
	mo: "months", month: "months", months: "months",
	y: "years", yr: "years", yrs: "years", year: "years", years: "years",
};
const ABSOLUTE_FORMATS = [
	"YYYY-MM-DD",
	"M/D/YYYY", "M/D/YY", "M/D",
	"MMM D YYYY", "MMM D, YYYY", "MMMM D YYYY", "MMMM D, YYYY",
	"D MMM YYYY", "D MMMM YYYY",
	"MMM D", "MMMM D", "D MMM", "D MMMM",
	"MMM Do", "MMMM Do", "Do MMM", "Do MMMM",
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Weekdays whose name starts with `prefix` (1-char prefixes must be unambiguous unless allowed). */
function matchWeekdays(prefix: string, allowAmbiguous: boolean): number[] {
	if (!prefix) return [];
	const hits = WEEKDAYS.flatMap((d, i) => (d.startsWith(prefix) ? [i] : []));
	if (!allowAmbiguous && prefix.length < 2 && hits.length > 1) return [];
	return hits;
}

/** Split a trailing time ("3pm", "at 3:30 pm", "15:00") off the query. */
function splitTime(q: string): { rest: string; time?: { h: number; m: number } } {
	const re = /(?:^|\s)(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)$|(?:^|\s)(?:at\s+)?(\d{1,2}):(\d{2})$/;
	const m = q.match(re);
	if (!m) return { rest: q };
	let h: number;
	let min: number;
	if (m[1] !== undefined) {
		h = parseInt(m[1], 10);
		min = m[2] ? parseInt(m[2], 10) : 0;
		const pm = m[3].startsWith("p");
		if (h < 1 || h > 12) return { rest: q };
		if (h === 12) h = 0;
		if (pm) h += 12;
	} else {
		h = parseInt(m[4], 10);
		min = parseInt(m[5], 10);
	}
	if (h > 23 || min > 59) return { rest: q };
	return { rest: q.slice(0, m.index).trim(), time: { h, m: min } };
}

function formatTime(t: { h: number; m: number }): string {
	const d = moment().hour(t.h).minute(t.m);
	return t.m === 0 ? d.format("ha") : d.format("h:mma");
}

/** Parse a natural-language date query into zero or more candidate dates. */
export function parseDateQuery(raw: string, now: Moment = moment()): DateMatch[] {
	const today = now.clone().startOf("day");
	const { rest, time } = splitTime(raw.trim().toLowerCase().replace(/\s+/g, " "));
	const q = rest;
	const out: Array<{ label: string; date: Moment }> = [];

	if (q === "" && time) out.push({ label: "Today", date: today.clone() });

	// today / tomorrow / yesterday (prefix match so "tom" works)
	for (const [word, offset] of KEYWORDS) {
		if (q && word.startsWith(q)) out.push({ label: cap(word), date: today.clone().add(offset, "days") });
	}

	// weekdays: "tue", "this tue", "next tuesday", "last fri"
	const wd = q.match(/^(?:(this|next|last)\s*)?([a-z]*)$/);
	if (wd) {
		const [, mod, name] = wd;
		const dayIdxs = matchWeekdays(name, mod !== undefined);
		for (const idx of dayIdxs) {
			const dayName = cap(WEEKDAYS[idx]);
			if (mod === "last") {
				const diff = ((today.day() - idx + 7) % 7) || 7;
				out.push({ label: `Last ${dayName}`, date: today.clone().subtract(diff, "days") });
			} else {
				// upcoming occurrence (strictly after today for "next", today counts otherwise)
				let diff = (idx - today.day() + 7) % 7;
				if (mod === "next" && diff === 0) diff = 7;
				const label = mod ? `${cap(mod)} ${dayName}` : dayName;
				out.push({ label, date: today.clone().add(diff, "days") });
			}
		}
		// "next w..." -> next week / month / year
		if (mod && mod !== "this") {
			const sign = mod === "next" ? 1 : -1;
			for (const unit of ["week", "month", "year"] as const) {
				if (unit.startsWith(name)) {
					out.push({ label: `${cap(mod)} ${unit}`, date: today.clone().add(sign, `${unit}s`) });
				}
			}
		}
		// bare prefix of "next" with nothing after -> hint
		if (!mod && name.length >= 2 && "next".startsWith(name)) {
			out.push({ label: "Next week", date: today.clone().add(1, "weeks") });
		}
	}

	// "in 3 days", "in 2 weeks", "3 days ago"
	const rel = q.match(/^in (\d+) ?([a-z]+)$/) ?? q.match(/^(\d+) ?([a-z]+) ago$/);
	if (rel && UNITS[rel[2]]) {
		const n = parseInt(rel[1], 10);
		const unit = UNITS[rel[2]];
		const ago = q.endsWith("ago");
		const label = ago ? `${n} ${unit} ago` : `In ${n} ${unit}`;
		out.push({ label: n === 1 ? label.replace(/s(\b| ago)/, "$1") : label, date: today.clone().add(ago ? -n : n, unit) });
	}

	// absolute dates: "nov 25", "11/25", "2026-11-25", "25 november 2027"
	if (/\d/.test(q)) {
		const abs = moment(q, ABSOLUTE_FORMATS, true);
		if (abs.isValid()) {
			const hasYear = /\d{4}/.test(q) || /^\d{1,2}\/\d{1,2}\/\d{2}$/.test(q);
			if (!hasYear) abs.year(today.year());
			out.push({ label: abs.format(hasYear || abs.year() !== today.year() ? "MMMM D, YYYY" : "MMMM D"), date: abs.startOf("day") });
		}
	}

	// de-dupe by date, keep first label
	const seen = new Set<string>();
	const timeText = time ? formatTime(time) : undefined;
	const nowMatch: DateMatch[] = !time && isNowQuery(q) ? [{ label: "Now", date: today.clone(), now: true }] : [];
	return nowMatch.concat(out
		.filter((d) => {
			const k = d.date.format("YYYY-MM-DD");
			if (seen.has(k)) return false;
			seen.add(k);
			return true;
		})
		.map((d) => ({ label: timeText ? `${d.label} ${timeText}` : d.label, date: d.date, time: timeText })));
}
