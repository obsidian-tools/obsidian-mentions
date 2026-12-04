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

export const DEFAULT_HOME_TIMEZONE = "America/New_York";

export interface TimeSettings {
	/** IANA zone the user calls home; times typed elsewhere get a zone suffix. */
	homeTimeZone: string;
}

/** The device's current IANA zone. */
export function deviceTimeZone(): string {
	return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** UTC offset of `zone` at instant `d`, in minutes. */
export function zoneOffsetMinutes(zone: string, d: Date): number {
	const p = new Intl.DateTimeFormat("en-US", {
		timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
		hour: "numeric", minute: "numeric", second: "numeric",
	}).formatToParts(d);
	const v = (t: string) => Number(p.find((x) => x.type === t)?.value);
	const asUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
	return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** Short zone name of `zone` at `d` ("PST", or "GMT+1" where Intl has no abbreviation). */
export function shortZoneName(zone: string, d: Date): string {
	const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(d);
	return parts.find((x) => x.type === "timeZoneName")?.value ?? zone;
}

/**
 * " PST"-style suffix for a time in the device's zone, or "" when that zone is
 * home (same zone, or the same UTC offset right now). Invalid zones give "".
 */
export function zoneSuffix(d: Date, home: string, device: string = deviceTimeZone()): string {
	try {
		if (home === device || zoneOffsetMinutes(home, d) === zoneOffsetMinutes(device, d)) return "";
		return ` ${shortZoneName(device, d)}`;
	} catch {
		return "";
	}
}

export function allTimeZones(): string[] {
	// SAFETY: supportedValuesOf is missing from older lib typings; optional-chained so absence yields [].
	const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
	return zones.includes("UTC") ? zones : [...zones, "UTC"];
}
