/**
 * Context-aware link presentation: a link to a person note renders as a pill
 * with their avatar, a link to a daily note gets a calendar icon, everything
 * else is left alone. Shared by the reading view (post processor) and Live
 * Preview (CodeMirror decorations).
 */
import { type App, getLinkpath, setIcon, type TFile } from "obsidian";
import { avatarSrc, describeDailyNote, fillAvatar, frontmatter, isPerson } from "./mentions";

export type LinkContext =
	| { kind: "person"; file: TFile; name: string; role: string | null; avatar: string | null }
	| { kind: "date"; label: string };

/** What `linktext` (e.g. `People/Ada Lovelace#Context`) points at, if it deserves special presentation. */
export function classifyLink(app: App, linktext: string, sourcePath: string): LinkContext | null {
	const linkpath = getLinkpath(linktext.trim());
	if (!linkpath) return null;
	const file = app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath);
	if (file && isPerson(app, file)) {
		const role = frontmatter(app, file)?.title;
		return {
			kind: "person",
			file,
			name: file.basename,
			role: typeof role === "string" && role ? role : null,
			avatar: avatarSrc(app, file),
		};
	}
	const label = describeDailyNote(app, file ? file.path.replace(/\.md$/, "") : linkpath);
	return label ? { kind: "date", label } : null;
}

/** A stable key for `ctx`, so unchanged decorations aren't redrawn. */
export function linkContextKey(ctx: LinkContext): string {
	return ctx.kind === "person" ? `person:${ctx.file.path}:${ctx.avatar ?? ""}` : `date:${ctx.label}`;
}

/** A person's avatar: their image, or their initial on a per-person color. */
export function createAvatarGlyph(name: string, src: string | null): HTMLElement {
	const el = document.createElement("span");
	el.className = "mention-link-glyph mention-link-person-glyph";
	el.setAttribute("aria-hidden", "true");
	fillAvatar(el, name, src);
	return el;
}

/** The calendar icon in front of a daily-note link. */
export function createDateGlyph(label: string): HTMLElement {
	const el = document.createElement("span");
	el.className = "mention-link-glyph mention-link-date-glyph";
	el.setAttribute("aria-label", label);
	setIcon(el, "calendar");
	return el;
}

/**
 * Turn `el` into a person pill: avatar, then `text`. The pill is a single
 * inline-flex box so the avatar is centered by layout, not by font metrics.
 */
export function fillPersonPill(el: HTMLElement, ctx: Extract<LinkContext, { kind: "person" }>, text: string): void {
	el.addClasses(["mention-link", "mention-pill"]);
	el.append(createAvatarGlyph(ctx.name, ctx.avatar));
	el.createSpan({ cls: "mention-pill-name", text });
}

/** Decorate the rendered internal links in a reading-view section. */
export function decorateRenderedLinks(app: App, root: HTMLElement, sourcePath: string): void {
	for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>("a.internal-link"))) {
		if (a.hasClass("mention-link")) continue;
		const href = a.getAttribute("data-href") ?? a.getAttribute("href");
		const ctx = href ? classifyLink(app, href, sourcePath) : null;
		if (!ctx) continue;
		if (ctx.kind === "person") {
			const text = a.textContent ?? ctx.name;
			a.empty();
			fillPersonPill(a, ctx, text);
			// inline-flex blocks inherited text decorations, so carry strikethrough over explicitly.
			if (a.closest("del, s")) a.addClass("is-struck");
			if (a.closest("li")?.matches(".task-list-item.is-checked")) a.addClass("is-done");
		} else {
			a.addClass("mention-link");
			a.prepend(createDateGlyph(ctx.label));
		}
	}
}
