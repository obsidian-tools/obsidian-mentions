/**
 * Notion-style `@` mentions: dates, people, places, and pages.
 *
 * The menu works in any Obsidian editor, including the Pi agent panel's input.
 */
import {
	type App,
	type Editor,
	type EditorPosition,
	EditorSuggest,
	type EditorSuggestContext,
	type EditorSuggestTriggerInfo,
	normalizePath,
	prepareFuzzySearch,
	renderMatches,
	type SearchResult,
	setIcon,
	type TFile,
} from "obsidian";
import { formatClockTime, zoneSuffix } from "./now";
import { type DateMatch, moment, parseDateQuery } from "./dates";
import { matchesHereQuery } from "./geo";
import { describePlace, inFolderOrTagged, isPlaceNote, parseLocation } from "./places";

export type MentionGroup = "Date" | "People" | "Places" | "Link to page";

interface BaseItem {
	group: MentionGroup;
	/** True for the first item in its group; render a header above it. */
	groupStart?: boolean;
}
export interface DateItem extends BaseItem {
	kind: "date";
	match: DateMatch;
}
export interface PersonItem extends BaseItem {
	kind: "person";
	file: TFile;
	name: string;
	/** Alias the query matched, if it matched an alias rather than the name. */
	alias?: string;
	matches: SearchResult["matches"] | null;
	score: number;
}
export interface PlaceItem extends BaseItem {
	kind: "place";
	file: TFile;
	name: string;
	/** Alias the query matched, if it matched an alias rather than the name. */
	alias?: string;
	matches: SearchResult["matches"] | null;
	score: number;
}
export interface PageItem extends BaseItem {
	kind: "page";
	file: TFile;
	matches: SearchResult["matches"] | null;
	score: number;
}
export interface NewPageItem extends BaseItem {
	kind: "new";
	name: string;
}
/** "Current location": resolved to a place note when picked. */
export interface HereItem extends BaseItem {
	kind: "here";
}
export type MentionItem = DateItem | PersonItem | PlaceItem | HereItem | PageItem | NewPageItem;
type NoteItem = PersonItem | PlaceItem | PageItem;

const MAX_QUERY = 40;
const PAGE_EXTENSIONS = new Set(["md", "canvas", "base"]);
const PAGE_ICONS: Record<string, string> = { md: "file-text", canvas: "layout-dashboard", base: "table" };

/**
 * Find an `@query` ending at the caret. `before` is the text from the start of
 * the line (or input) up to the caret. Returns the offset of the `@`.
 */
export function findMentionTrigger(before: string): { start: number; query: string } | null {
	const at = before.lastIndexOf("@");
	if (at < 0) return null;
	// Only at a word boundary, so emails (ada@example.com) don't open the menu.
	const prev = at === 0 ? "" : before[at - 1];
	if (prev && !/[\s(\[{"'>*_~-]/.test(prev)) return null;
	const query = before.slice(at + 1);
	if (query.length > MAX_QUERY) return null;
	if (/^\s|\s{2}|[@\[\]|#^\n]/.test(query)) return null;
	if (query.split(" ").length > 4) return null;
	return { start: at, query };
}

/** Menu items for `query`, grouped Date → People → Places → Link to page. */
export function getMentionItems(app: App, rawQuery: string, sourcePath = "", opts: { here?: boolean } = {}): MentionItem[] {
	const query = rawQuery.trim();
	const items: MentionItem[] = [];

	const dates = query ? parseDateQuery(query) : [...parseDateQuery("today"), ...parseDateQuery("tomorrow")];
	items.push(...dates.slice(0, 4).map((match): DateItem => ({ kind: "date", group: "Date", match })));

	const recent = new Map(app.workspace.getLastOpenFiles().map((p, i) => [p, i]));
	const people: PersonItem[] = [];
	const places: PlaceItem[] = [];
	const pages: PageItem[] = [];
	const fuzzy = query ? prepareFuzzySearch(query) : null;
	let exactExists = false;

	for (const file of app.vault.getFiles()) {
		if (!PAGE_EXTENSIONS.has(file.extension) || file.path === sourcePath) continue;
		const aliases = getAliases(app, file);
		if (query && [file.basename, ...aliases].some((n) => n.toLowerCase() === query.toLowerCase())) exactExists = true;

		let score = 0;
		let matches: SearchResult["matches"] | null = null;
		let alias: string | undefined;
		if (fuzzy) {
			const best = bestMatch(fuzzy, query, file.basename, aliases);
			if (!best) continue;
			({ score, matches, alias } = best);
		}
		if (isPerson(app, file)) people.push({ kind: "person", group: "People", file, name: file.basename, alias, matches, score });
		else if (isPlace(app, file)) places.push({ kind: "place", group: "Places", file, name: file.basename, alias, matches, score });
		else pages.push({ kind: "page", group: "Link to page", file, matches, score });
	}

	const linkCounts = inboundLinkCounts(app);
	const rank = (a: NoteItem, b: NoteItem) => {
		if (query && a.score !== b.score) return b.score - a.score;
		const ra = recent.get(a.file.path) ?? Number.POSITIVE_INFINITY;
		const rb = recent.get(b.file.path) ?? Number.POSITIVE_INFINITY;
		if (ra !== rb) return ra - rb;
		if (a.kind !== "page") return (linkCounts.get(b.file.path) ?? 0) - (linkCounts.get(a.file.path) ?? 0);
		return b.file.stat.mtime - a.file.stat.mtime;
	};
	people.sort(rank);
	places.sort(rank);
	pages.sort(rank);

	items.push(...people.slice(0, query ? 6 : 4));
	if (opts.here && matchesHereQuery(query)) items.push({ kind: "here", group: "Places" });
	items.push(...places.slice(0, query ? 6 : 3));
	items.push(...pages.slice(0, query ? 8 : 5));
	// Offer to create a page, unless the query is a date ("next tue 3pm").
	if (query && !exactExists && dates.length === 0) items.push({ kind: "new", group: "Link to page", name: query });

	let last: MentionGroup | null = null;
	for (const item of items) {
		item.groupStart = item.group !== last;
		last = item.group;
	}
	return items;
}

/** A non-selectable section header ("Date", "People", …). */
export function createMentionHeader(group: MentionGroup): HTMLElement {
	const el = document.createElement("div");
	el.className = "mention-group-header";
	el.textContent = group;
	return el;
}

/** Fill a suggestion row for `item`. */
export function renderMentionItem(app: App, item: MentionItem, el: HTMLElement): void {
	el.addClass("mention-item");
	const icon = el.createDiv({ cls: "mention-icon" });
	const body = el.createDiv({ cls: "mention-body" });
	const title = body.createDiv({ cls: "mention-title" });

	switch (item.kind) {
		case "date": {
			setIcon(icon, "clock");
			title.createSpan({ text: item.match.label });
			if (!item.match.label.startsWith(item.match.date.format("MMMM D"))) {
				title.createSpan({ cls: "mention-aside", text: `— ${item.match.date.format("MMMM D, YYYY")}` });
			}
			break;
		}
		case "person": {
			icon.addClass("mention-avatar");
			fillAvatar(icon, item.name, avatarSrc(app, item.file));
			renderName(title, item);
			const role = frontmatter(app, item.file)?.title;
			if (typeof role === "string" && role) title.createSpan({ cls: "mention-aside", text: role });
			break;
		}
		case "place": {
			setIcon(icon, "map-pin");
			renderName(title, item);
			const where = placeDescription(app, item.file);
			if (where) body.createDiv({ cls: "mention-subtitle", text: where });
			break;
		}
		case "here": {
			setIcon(icon, "locate");
			title.createSpan({ text: "Current location" });
			body.createDiv({ cls: "mention-subtitle", text: "Link the place you're at, or create it" });
			break;
		}
		case "page": {
			setIcon(icon, PAGE_ICONS[item.file.extension] ?? "file-text");
			renderMatches(title.createSpan(), item.file.basename, item.matches);
			const folder = breadcrumb(item.file.parent?.path ?? "");
			if (folder) body.createDiv({ cls: "mention-subtitle", text: folder });
			break;
		}
		case "new": {
			setIcon(icon, "plus");
			title.createSpan({ text: "New page " });
			title.createSpan({ cls: "mention-new-name", text: `“${item.name}”` });
			break;
		}
	}
}

/**
 * The text to insert for `item`. By default links follow the vault's link
 * settings; `wikilink: true` always produces `[[...]]`.
 */
export function mentionText(app: App, item: MentionItem, sourcePath = "", opts: { wikilink?: boolean; clock?: () => Date; homeTimeZone?: string; deviceTimeZone?: string } = {}): string {
	const link = (file: TFile, alias?: string) =>
		opts.wikilink
			? `[[${app.metadataCache.fileToLinktext(file, sourcePath, true)}${alias ? `|${alias}` : ""}]]`
			: app.fileManager.generateMarkdownLink(file, sourcePath, undefined, alias);
	switch (item.kind) {
		case "date": {
			const { format, folder } = dailyNoteOptions(app);
			let { date, time } = item.match;
			const d = (opts.clock ?? (() => new Date()))();
			if (item.match.now) {
				// Captured at pick time, not when the menu opened.
				date = moment(d);
				time = formatClockTime(d);
			}
			const name = date.format(format);
			const file = app.vault.getFileByPath(normalizePath(folder ? `${folder}/${name}.md` : `${name}.md`));
			const text = file ? link(file) : `[[${name}]]`;
			if (!time) return text;
			// Away from home, say which zone the time is in.
			const zone = opts.homeTimeZone ? zoneSuffix(d, opts.homeTimeZone, opts.deviceTimeZone) : "";
			return `${text} ${time}${zone}`;
		}
		case "person":
		case "place":
			return link(item.file, item.alias);
		case "page":
			return link(item.file);
		case "new":
			return `[[${item.name}]]`;
		case "here":
			// Resolved asynchronously by the suggest; never inserted as text.
			return "";
	}
}

/** Daily-notes core plugin settings (format and folder). */
export function dailyNoteOptions(app: App): { format: string; folder: string } {
	// SAFETY: `internalPlugins` is undocumented; every access is optional-chained with defaults below.
	const internal = (app as unknown as {
		internalPlugins?: { getPluginById(id: string): { instance?: { options?: { format?: string; folder?: string } } } | null };
	}).internalPlugins;
	const options = internal?.getPluginById("daily-notes")?.instance?.options;
	return { format: options?.format || "YYYY-MM-DD", folder: (options?.folder ?? "").replace(/^\/+|\/+$/g, "") };
}

/**
 * If `linkpath` names a daily note (per the daily-notes format), the date it
 * stands for, e.g. "Tuesday, November 24, 2026".
 */
export function describeDailyNote(app: App, linkpath: string): string | null {
	const { format, folder } = dailyNoteOptions(app);
	const name = folder && linkpath.startsWith(`${folder}/`) ? linkpath.slice(folder.length + 1) : linkpath;
	const date = moment(name, format, true);
	return date.isValid() ? date.format("dddd, MMMM D, YYYY") : null;
}

export interface MentionSuggestOptions {
	/** Only trigger in editors this accepts (default: all). */
	accept?: (editor: Editor, file: TFile | null) => boolean;
	/** Always insert `[[wikilinks]]`, regardless of the vault's link format. */
	wikilink?: boolean;
	/** Home IANA zone; times picked in another offset get a zone suffix. */
	homeTimeZone?: () => string;
	/** Home IANA zone; times picked in another offset get a zone suffix. */
	homeTimeZone?: () => string;
	/** Offer "Current location"; resolves to the place note to link, or null (after telling the user why). */
	currentPlace?: () => Promise<TFile | null>;
}

/** The `@` menu as an Obsidian EditorSuggest. */
export class MentionEditorSuggest extends EditorSuggest<MentionItem> {
	constructor(
		app: App,
		private opts: MentionSuggestOptions = {},
	) {
		super(app);
		this.limit = 50;
		// SAFETY: `suggestEl` is an undocumented PopoverSuggest field; optional-chained so a missing field is a no-op.
		(this as unknown as { suggestEl?: HTMLElement }).suggestEl?.addClass("mention-suggest");
		this.setInstructions([
			{ command: "↑↓", purpose: "navigate" },
			{ command: "↵", purpose: "insert" },
			{ command: "esc", purpose: "dismiss" },
		]);
	}

	onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
		if (this.opts.accept && !this.opts.accept(editor, file)) return null;
		const hit = findMentionTrigger(editor.getLine(cursor.line).slice(0, cursor.ch));
		if (!hit) return null;
		return { start: { line: cursor.line, ch: hit.start }, end: cursor, query: hit.query };
	}

	getSuggestions(ctx: EditorSuggestContext): MentionItem[] {
		return getMentionItems(this.app, ctx.query, ctx.file?.path ?? "", { here: !!this.opts.currentPlace });
	}

	renderSuggestion(item: MentionItem, el: HTMLElement): void {
		// EditorSuggest creates `el` inside its container before calling us, so a
		// header can be inserted as a sibling without becoming selectable.
		if (item.groupStart && el.parentElement) el.parentElement.insertBefore(createMentionHeader(item.group), el);
		renderMentionItem(this.app, item, el);
	}

	selectSuggestion(item: MentionItem, _evt: MouseEvent | KeyboardEvent): void {
		const ctx = this.context;
		if (!ctx) return;
		if (item.kind === "here") {
			void this.insertCurrentPlace(ctx);
			return;
		}
		let text = mentionText(this.app, item, ctx.file?.path ?? "", { wikilink: this.opts.wikilink, homeTimeZone: this.opts.homeTimeZone?.() });
		const after = ctx.editor.getRange(ctx.end, { line: ctx.end.line, ch: ctx.end.ch + 1 });
		if (!/\s/.test(after)) text += " ";
		ctx.editor.replaceRange(text, ctx.start, ctx.end);
		ctx.editor.setCursor({ line: ctx.start.line, ch: ctx.start.ch + text.length });
	}

	/**
	 * Locate, then replace the typed `@query` with a link to the place. The
	 * query stays in place while locating; if the user edited it meanwhile, the
	 * link goes at the cursor instead. Nothing is inserted on failure.
	 */
	private async insertCurrentPlace(ctx: EditorSuggestContext): Promise<void> {
		const { editor, start, end } = ctx;
		const typed = editor.getRange(start, end);
		const sourcePath = ctx.file?.path ?? "";
		const file = await this.opts.currentPlace?.();
		if (!file) return;
		const item: PlaceItem = { kind: "place", group: "Places", file, name: file.basename, matches: null, score: 0 };
		let text = mentionText(this.app, item, sourcePath, { wikilink: this.opts.wikilink, homeTimeZone: this.opts.homeTimeZone?.() });
		const stillThere = end.line < editor.lineCount() && editor.getRange(start, end) === typed;
		const from = stillThere ? start : editor.getCursor();
		const to = stillThere ? end : from;
		const after = editor.getRange(to, { line: to.line, ch: to.ch + 1 });
		if (!/\s/.test(after)) text += " ";
		editor.replaceRange(text, from, to);
		editor.setCursor({ line: from.line, ch: from.ch + text.length });
		editor.focus();
	}
}

// --- helpers

export function frontmatter(app: App, file: TFile): Record<string, unknown> | undefined {
	return app.metadataCache.getFileCache(file)?.frontmatter;
}

function getAliases(app: App, file: TFile): string[] {
	const raw = frontmatter(app, file)?.aliases;
	if (Array.isArray(raw)) return raw.filter((a): a is string => typeof a === "string" && a.length > 0);
	if (typeof raw === "string" && raw) return [raw];
	return [];
}

/** A person note: under `People/`, or tagged `#person`. */
export function isPerson(app: App, file: TFile): boolean {
	return inFolderOrTagged(file.path, frontmatter(app, file)?.tags, "People", "person");
}

/** A place note: under `Places/`, or tagged `#place`. A note that is also a person counts as a person. */
export function isPlace(app: App, file: TFile): boolean {
	return isPlaceNote(file.path, frontmatter(app, file)?.tags) && !isPerson(app, file);
}

/** A place's address, else its `location` coordinates, for tooltips and the menu. */
export function placeDescription(app: App, file: TFile): string | null {
	const fm = frontmatter(app, file);
	return describePlace(fm?.address, parseLocation(fm?.location));
}

/**
 * Fill `el` with `name`'s avatar: the image if there is one, else their
 * initial on a per-person color (also the fallback if the image fails to load).
 */
export function fillAvatar(el: HTMLElement, name: string, src: string | null): void {
	el.style.setProperty("--mention-hue", String(avatarHue(name)));
	const initial = () => {
		el.empty();
		el.removeClass("has-image");
		el.createSpan({ cls: "mention-initial", text: name.trim().charAt(0).toUpperCase() });
	};
	const image = (src: string) => {
		el.empty();
		el.addClass("has-image");
		const img = el.createEl("img", { attr: { src, alt: "", referrerpolicy: "no-referrer" } });
		img.addEventListener("error", initial, { once: true });
	};
	if (src) image(src);
	else initial();
}

/** A stable hue (0–359) for `name`, so a person's initial avatar is always the same color. */
export function avatarHue(name: string): number {
	let h = 0;
	for (const ch of name.trim().toLowerCase()) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 360;
	return h;
}

/**
 * The person's avatar image, from frontmatter `avatar`, `image` or `photo`: a
 * URL, a `[[link]]`/`![[embed]]` to a vault image, or a vault path.
 */
export function avatarSrc(app: App, file: TFile): string | null {
	const fm = frontmatter(app, file);
	const raw = fm?.avatar ?? fm?.image ?? fm?.photo;
	if (typeof raw !== "string" || !raw) return null;
	if (/^https?:\/\//.test(raw)) return raw;
	const linkpath = raw.replace(/^!?\[\[|\]\]$/g, "").split("|")[0];
	const target = app.metadataCache.getFirstLinkpathDest(linkpath, file.path);
	return target ? app.vault.getResourcePath(target) : null;
}

const linkCountCache = new WeakMap<App, { at: number; counts: Map<string, number> }>();
function inboundLinkCounts(app: App): Map<string, number> {
	const cached = linkCountCache.get(app);
	if (cached && Date.now() - cached.at < 10_000) return cached.counts;
	const counts = new Map<string, number>();
	for (const targets of Object.values(app.metadataCache.resolvedLinks)) {
		for (const [dest, n] of Object.entries(targets)) counts.set(dest, (counts.get(dest) ?? 0) + n);
	}
	linkCountCache.set(app, { at: Date.now(), counts });
	return counts;
}

function bestMatch(
	fuzzy: (text: string) => SearchResult | null,
	query: string,
	name: string,
	aliases: string[],
): { score: number; matches: SearchResult["matches"]; alias?: string } | null {
	const q = query.toLowerCase();
	let best: { score: number; matches: SearchResult["matches"]; alias?: string } | null = null;
	const candidates: Array<[string, string | undefined]> = [[name, undefined], ...aliases.map((a): [string, string] => [a, a])];
	for (const [text, alias] of candidates) {
		const r = fuzzy(text);
		if (!r) continue;
		// Boost prefix / word-prefix matches so "ad" ranks "Adam" above "Brad".
		const lower = text.toLowerCase();
		let score = r.score;
		if (lower.startsWith(q)) score += 10;
		else if (lower.split(/\s+/).some((w) => w.startsWith(q))) score += 5;
		// Ties go to the real name (it's first), not an alias.
		if (!best || score > best.score) best = { score, matches: r.matches, alias };
	}
	return best;
}

/** A person's or place's name, with the alias the query matched (if any) beside it. */
function renderName(title: HTMLElement, item: PersonItem | PlaceItem): void {
	if (item.alias) {
		title.createSpan({ text: item.name });
		renderMatches(title.createSpan({ cls: "mention-aside" }), item.alias, item.matches);
	} else {
		renderMatches(title.createSpan(), item.name, item.matches);
	}
}

function breadcrumb(path: string): string {
	if (!path || path === "/") return "";
	const parts = path.split("/");
	return parts.length > 3 ? `${parts[0]} / … / ${parts[parts.length - 1]}` : parts.join(" / ");
}
