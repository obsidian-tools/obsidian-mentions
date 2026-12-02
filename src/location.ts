/**
 * "Current location" for the `@` menu.
 *
 * The position comes from `navigator.geolocation` on desktop and mobile. On
 * macOS desktop it works once Obsidian is allowed in System Settings →
 * Privacy & Security → Location Services; until then it times out silently.
 * If it fails, an approximate city-level position from the IP address is used
 * (when network lookups are on), clearly labelled as such.
 *
 * The network is only used after the user picks the "Current location" item.
 */
import { type App, Modal, Notice, normalizePath, Platform, requestUrl, Setting, TFile } from "obsidian";
import { formatDistance, ipPlace, nearestPlace, nominatimPlace, type PlaceGuess, placeNoteContent, safeFileName } from "./geo";
import { isPlace, frontmatter } from "./mentions";
import { type LatLng, PLACES_FOLDER, parseLocation } from "./places";

export interface LocationSettings {
	/** An existing place within this many meters is linked instead of creating a new one. */
	matchRadius: number;
	/** Allow reverse geocoding (OpenStreetMap Nominatim) and the IP fallback. */
	networkLookups: boolean;
}

export const DEFAULT_LOCATION_SETTINGS: LocationSettings = {
	matchRadius: 150,
	networkLookups: true,
};

/** A position fix and where it came from. */
export interface Fix {
	location: LatLng;
	source: "gps" | "ip";
	/** Accuracy radius in meters, if known. */
	accuracy?: number;
	/** For IP fixes: the city the IP lookup named. */
	guess?: PlaceGuess;
}

export class LocationError extends Error {
	constructor(
		message: string,
		/** The user can fix it by allowing location access, rather than a transient failure. */
		readonly permission = false,
	) {
		super(message);
	}
}

const USER_AGENT = "obsidian-mentions/0.2 (+https://github.com/obsidian-tools/obsidian-mentions)";

// --- position sources

/** The browser/Capacitor Geolocation API. */
export function gpsFix(timeout: number): Promise<Fix> {
	return new Promise((resolve, reject) => {
		if (!navigator.geolocation) return reject(new LocationError("Location isn't available on this device."));
		// Without permission, Electron can hang without calling either callback, so keep our own timer.
		const timer = window.setTimeout(() => reject(new LocationError("Location timed out.", true)), timeout + 1000);
		navigator.geolocation.getCurrentPosition(
			(p) => {
				window.clearTimeout(timer);
				resolve({ location: [p.coords.latitude, p.coords.longitude], source: "gps", accuracy: p.coords.accuracy });
			},
			(e) => {
				window.clearTimeout(timer);
				if (e.code === e.PERMISSION_DENIED) reject(new LocationError("Location permission was denied.", true));
				else if (e.code === e.TIMEOUT) reject(new LocationError("Location timed out.", true));
				else reject(new LocationError(e.message || "Location unavailable."));
			},
			{ enableHighAccuracy: true, timeout, maximumAge: 30_000 },
		);
	});
}

/** Where to allow location access on this platform. */
export function permissionHint(): string {
	if (Platform.isMacOS && Platform.isDesktopApp) return "Turn on Location Services for Obsidian in System Settings → Privacy & Security → Location Services, then restart Obsidian.";
	if (Platform.isWin) return "Turn on location access for desktop apps in Settings → Privacy & security → Location.";
	if (Platform.isMobileApp) return "Allow location access for Obsidian in your device's settings.";
	return "Allow location access for Obsidian in your system settings.";
}

/** Approximate, city-level position from the IP address. */
export async function ipFix(): Promise<Fix> {
	const r = await requestUrl({ url: "https://get.geojs.io/v1/ip/geo.json", headers: { "User-Agent": USER_AGENT }, throw: false });
	const guess = r.status === 200 ? ipPlace(r.json) : null;
	if (!guess) throw new LocationError("Couldn't estimate a location from the IP address.");
	return { location: guess.location, source: "ip", guess };
}

/**
 * The device position; if that fails and network lookups are on, the IP
 * guess (`onFallback` is told why).
 */
export async function locate(settings: LocationSettings, onFallback: (why: LocationError) => void): Promise<Fix> {
	try {
		return await gpsFix(25_000);
	} catch (e) {
		const err = e instanceof LocationError ? e : new LocationError(String(e));
		if (!settings.networkLookups) throw err;
		onFallback(err);
		return ipFix();
	}
}

// --- reverse geocoding

const geocodeCache = new Map<string, PlaceGuess | null>();
let lastNominatim = 0;

/** Name and address for `location` from OpenStreetMap Nominatim (≤ 1 request/s, cached per ~10 m). */
export async function reverseGeocode(location: LatLng): Promise<PlaceGuess | null> {
	const key = `${location[0].toFixed(4)},${location[1].toFixed(4)}`;
	if (geocodeCache.has(key)) return geocodeCache.get(key) ?? null;
	const wait = lastNominatim + 1100 - Date.now();
	if (wait > 0) await new Promise((r) => window.setTimeout(r, wait));
	lastNominatim = Date.now();
	const lang = encodeURIComponent(navigator.language || "en");
	// No Referer header: Obsidian blocks requests that set one.
	const r = await requestUrl({
		url: `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${location[0]}&lon=${location[1]}&accept-language=${lang}`,
		headers: { "User-Agent": USER_AGENT },
		throw: false,
	});
	if (r.status !== 200) return null;
	const guess = nominatimPlace(r.json);
	geocodeCache.set(key, guess);
	return guess;
}

// --- place notes

/** Place notes with `location` coordinates. */
export function placesWithLocation(app: App): { file: TFile; location: LatLng }[] {
	const out: { file: TFile; location: LatLng }[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		if (!isPlace(app, file)) continue;
		const location = parseLocation(frontmatter(app, file)?.location);
		if (location) out.push({ file, location });
	}
	return out;
}

/** Create `Places/<name>.md` for a place, or return the existing note of that name. */
export async function createPlaceNote(app: App, name: string, place: { location: LatLng; address: string | null; approximate?: boolean }): Promise<TFile> {
	const path = normalizePath(`${PLACES_FOLDER}/${safeFileName(name)}.md`);
	const existing = app.vault.getFileByPath(path);
	if (existing) return existing;
	if (!app.vault.getFolderByPath(PLACES_FOLDER)) await app.vault.createFolder(PLACES_FOLDER);
	return app.vault.create(path, placeNoteContent(place));
}

/**
 * Ask to create a place note: one field with the suggested name, Enter
 * creates it. Resolves to the new (or existing) note, or null if dismissed.
 */
export function confirmNewPlace(app: App, guess: PlaceGuess, fix: Fix): Promise<TFile | null> {
	return new Promise((resolve) => {
		let done = false;
		const modal = new Modal(app);
		modal.setTitle(fix.source === "ip" ? "New place (approximate)" : "New place");
		let name = guess.name;
		const create = async () => {
			if (done || !name.trim()) return;
			done = true;
			modal.close();
			try {
				resolve(await createPlaceNote(app, name, { location: fix.location, address: guess.address, approximate: fix.source === "ip" }));
			} catch (e) {
				new Notice(`Couldn't create the place note: ${e instanceof Error ? e.message : String(e)}`);
				resolve(null);
			}
		};
		const desc = [guess.address, `${fix.location[0].toFixed(5)}, ${fix.location[1].toFixed(5)}`].filter(Boolean).join(" · ");
		modal.contentEl.createEl("p", { cls: "mention-place-desc", text: desc });
		if (fix.source === "ip") {
			modal.contentEl.createEl("p", { cls: "mention-place-warning", text: "Approximate (city), estimated from your IP address." });
		}
		new Setting(modal.contentEl).setName("Name").addText((t) => {
			t.setValue(name).onChange((v) => (name = v));
			t.inputEl.addEventListener("keydown", (e) => {
				if (e.key === "Enter" && !e.isComposing) {
					e.preventDefault();
					void create();
				}
			});
			window.setTimeout(() => t.inputEl.select(), 0);
		});
		new Setting(modal.contentEl).addButton((b) => b.setButtonText(`Create in ${PLACES_FOLDER}/ and link`).setCta().onClick(() => void create()));
		modal.onClose = () => {
			if (!done) {
				done = true;
				resolve(null);
			}
		};
		modal.open();
	});
}

/**
 * The whole "Current location" flow: locate, link an existing place within
 * the radius, otherwise name the spot and offer to create a place note.
 * Resolves to the note to link, or null (after telling the user why).
 */
export async function resolveCurrentPlace(app: App, settings: LocationSettings): Promise<TFile | null> {
	const locating = new Notice("Locating…", 0);
	let fix: Fix;
	try {
		fix = await locate(settings, (why) => {
			const hint = why.permission ? ` ${permissionHint()}` : "";
			new Notice(`${why.message}${hint}\nUsing an approximate (city) location from your IP address instead.`, 12000);
		});
	} catch (e) {
		locating.hide();
		const err = e instanceof LocationError ? e : new LocationError(String(e));
		const hint = err.permission ? ` ${permissionHint()}` : "";
		new Notice(`Couldn't get your location: ${err.message}${hint}`, 12000);
		return null;
	}

	// IP fixes are city-level: never snap them to a nearby venue.
	if (fix.source === "gps") {
		const near = nearestPlace(fix.location, placesWithLocation(app), settings.matchRadius);
		if (near) {
			locating.hide();
			new Notice(`📍 ${near.file.basename} (${formatDistance(near.distance)} away)`, 3000);
			return near.file;
		}
	}

	let guess: PlaceGuess | null = fix.guess ?? null;
	if (!guess && settings.networkLookups) {
		locating.setMessage("Finding the address…");
		try {
			guess = await reverseGeocode(fix.location);
		} catch {
			guess = null;
		}
	}
	locating.hide();
	guess ??= { name: `Place at ${fix.location[0].toFixed(4)}, ${fix.location[1].toFixed(4)}`, address: null };
	return confirmNewPlace(app, guess, fix);
}
