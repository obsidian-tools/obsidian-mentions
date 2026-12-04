/** `@now`: pure helpers (no Obsidian imports) so they can be unit-tested. */

/** True for "n", "no", "now": prefixes of "now" that should offer the Now item. */
export function isNowQuery(q: string): boolean {
	const s = q.trim().toLowerCase();
	return s.length > 0 && "now".startsWith(s);
}

/** Time text for `d`, same shape as typed times: "3pm", "3:05pm". Minutes rounded down. */
export function formatClockTime(d: Date): string {
	const h = d.getHours();
	const m = d.getMinutes();
	const h12 = h % 12 === 0 ? 12 : h % 12;
	const suffix = h < 12 ? "am" : "pm";
	return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}
