/**
 * Current-location helpers with no Obsidian imports, so they can be unit
 * tested with `node --test`: distance math, parsing what the location sources
 * return, naming a place, and the new place note's contents.
 */
import type { LatLng } from "./places.ts";

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
	const R = 6_371_008.8;
	const rad = (d: number) => (d * Math.PI) / 180;
	const dLat = rad(b[0] - a[0]);
	const dLng = rad(b[1] - a[1]);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
	return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The candidate closest to `here`, if it is within `radius` meters. */
export function nearestPlace<T extends { location: LatLng }>(here: LatLng, candidates: T[], radius: number): (T & { distance: number }) | null {
	let best: (T & { distance: number }) | null = null;
	for (const c of candidates) {
		const distance = distanceMeters(here, c.location);
		if (distance <= radius && (!best || distance < best.distance)) best = { ...c, distance };
	}
	return best;
}

/** "40 m", "1.2 km". */
export function formatDistance(meters: number): string {
	return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

/** Words that pick the "Current location" item in the `@` menu. */
const HERE_WORDS = ["here", "current location", "location", "my location", "where am i", "near me"];

/** Whether `query` asks for the current location: empty, or a prefix of one of the words above. */
export function matchesHereQuery(query: string): boolean {
	const q = query.trim().toLowerCase().replace(/\s+/g, " ");
	if (!q) return true;
	return HERE_WORDS.some((w) => w.startsWith(q) || w.split(" ").some((part, i) => i > 0 && part.startsWith(q) && q.length >= 3));
}

/** A place found for the current position: what to call its note, and its address. */
export interface PlaceGuess {
	name: string;
	address: string | null;
}

/** Nominatim's `address` object (only the fields used here). */
type NominatimAddress = Partial<
	Record<"house_number" | "road" | "pedestrian" | "footway" | "neighbourhood" | "suburb" | "quarter" | "city" | "town" | "village" | "hamlet" | "municipality" | "county" | "state" | "postcode" | "country" | "country_code", string>
>;

// Countries that write the house number before the street.
const NUMBER_FIRST = new Set(["us", "ca", "gb", "ie", "au", "nz", "za", "in", "ph", "sg", "my", "fr", "lu", "il"]);

/**
 * Name and address from a Nominatim `/reverse?format=jsonv2&addressdetails=1`
 * response: "Blue Bottle Coffee, Oakland" for a named venue, else the street
 * address ("300 Webster St, Oakland"), else the locality.
 */
export function nominatimPlace(json: unknown): PlaceGuess | null {
	if (!json || typeof json !== "object") return null;
	const r = json as { name?: unknown; display_name?: unknown; address?: NominatimAddress; error?: unknown };
	if (r.error) return null;
	const a = r.address ?? {};
	const locality = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.municipality ?? a.county;
	const road = a.road ?? a.pedestrian ?? a.footway;
	const numberFirst = NUMBER_FIRST.has((a.country_code ?? "").toLowerCase());
	const street = road ? (a.house_number ? (numberFirst ? `${a.house_number} ${road}` : `${road} ${a.house_number}`) : road) : null;
	const venue = typeof r.name === "string" && r.name.trim() && r.name !== road ? r.name.trim() : null;

	const primary = venue ?? street ?? a.neighbourhood ?? a.quarter ?? a.suburb ?? locality;
	if (!primary) {
		const display = typeof r.display_name === "string" ? r.display_name : "";
		if (!display) return null;
		return { name: display.split(",").slice(0, 2).join(",").trim(), address: display };
	}
	const name = locality && locality !== primary ? `${primary}, ${locality}` : primary;
	const cityLine = [a.postcode, locality].filter(Boolean).join(" ");
	const address = [street, cityLine || null, a.state, a.country].filter(
		(p, i, all): p is string => typeof p === "string" && p.length > 0 && all.indexOf(p) === i,
	);
	return { name, address: address.length ? address.join(", ") : null };
}

/** An approximate position from an IP lookup (get.geojs.io's `/v1/ip/geo.json`). */
export interface IpGuess extends PlaceGuess {
	location: LatLng;
}

export function ipPlace(json: unknown): IpGuess | null {
	if (!json || typeof json !== "object") return null;
	const r = json as Record<string, unknown>;
	const lat = Number(r.latitude);
	const lng = Number(r.longitude);
	if (!Number.isFinite(lat) || !Number.isFinite(lng) || r.latitude === undefined || r.longitude === undefined) return null;
	const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
	const city = str(r.city);
	const region = str(r.region);
	const country = str(r.country);
	const parts = [city, region, country].filter((p, i, all): p is string => !!p && all.indexOf(p) === i);
	if (!parts.length) return null;
	return { name: city ?? parts[0], address: parts.join(", "), location: [lat, lng] };
}

/** `name` made safe as a file name (no `\ / : * ? " < > | # ^ [ ]`), trimmed to 100 characters. */
export function safeFileName(name: string): string {
	const cleaned = name
		.replace(/[\\/:*?"<>|#^[\]]/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^\.+/, "");
	return cleaned.slice(0, 100).trim() || "Untitled place";
}

/** Round to 6 decimals (~10 cm), plenty for a place. */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** The contents of a new place note: Map View-style `location`, `address`, and the `place` tag. */
export function placeNoteContent(place: { location: LatLng; address: string | null; approximate?: boolean }): string {
	const lines = ["---", "tags: [place]", `location: [${round6(place.location[0])}, ${round6(place.location[1])}]`];
	// JSON strings are valid YAML double-quoted scalars, so any address is safe.
	if (place.address) lines.push(`address: ${JSON.stringify(place.address)}`);
	if (place.approximate) lines.push("approximate: true");
	lines.push("---", "");
	return lines.join("\n");
}
