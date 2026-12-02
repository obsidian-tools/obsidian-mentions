/**
 * Place notes: the pure parts (no Obsidian imports), so they can be unit
 * tested with `node --test`.
 *
 * A note is a place if it lives in a top-level `Places/` folder or is tagged
 * `place`. Coordinates use the Map View plugin's convention,
 * `location: [lat, lng]`, with an optional `address`.
 */

export type LatLng = [lat: number, lng: number];

export const PLACES_FOLDER = "Places";
export const PLACE_TAG = "place";

/** Frontmatter `tags` as a list of bare tag names (no `#`). Accepts a list or a comma/space separated string. */
export function tagList(tags: unknown): string[] {
	let list: unknown[] = [];
	if (Array.isArray(tags)) list = tags;
	else if (typeof tags === "string") list = tags.split(/[,\s]+/);
	return list.filter((t): t is string => typeof t === "string" && t.length > 0).map((t) => t.replace(/^#/, ""));
}

/** Whether a note at `path` with frontmatter `tags` is in top-level `folder/` or tagged `tag`. */
export function inFolderOrTagged(path: string, tags: unknown, folder: string, tag: string): boolean {
	if (!path.endsWith(".md")) return false;
	if (path.startsWith(`${folder}/`)) return true;
	return tagList(tags).includes(tag);
}

/** A place note: under `Places/`, or tagged `place`. */
export function isPlaceNote(path: string, tags: unknown): boolean {
	return inFolderOrTagged(path, tags, PLACES_FOLDER, PLACE_TAG);
}

/**
 * Coordinates from frontmatter `location`: `[lat, lng]` (numbers or numeric
 * strings, as Map View writes them) or a `"lat, lng"` string. Null if missing
 * or out of range.
 */
export function parseLocation(raw: unknown): LatLng | null {
	let parts: unknown[];
	if (Array.isArray(raw)) parts = raw;
	else if (typeof raw === "string") parts = raw.split(",");
	else return null;
	if (parts.length !== 2) return null;
	const [lat, lng] = parts.map((p) => (typeof p === "number" ? p : typeof p === "string" && p.trim() ? Number(p) : Number.NaN));
	if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
	if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
	return [lat, lng];
}

/** A one-line description of a place for tooltips and the menu: its address, else its coordinates. */
export function describePlace(address: unknown, location: LatLng | null): string | null {
	if (typeof address === "string" && address.trim()) return address.trim();
	if (location) return `${location[0].toFixed(5)}, ${location[1].toFixed(5)}`;
	return null;
}
