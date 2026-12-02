/**
 * Live Preview link decorations (see ./links):
 * - a person link's visible text is replaced by a pill (avatar + text);
 * - a daily-note link is prefixed with a calendar icon, a place link with a map pin.
 *
 * Only active in Live Preview, and only while the caret is outside the link:
 * once Obsidian reveals the raw `[[...]]` source, it's left untouched.
 */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, Prec, type Range, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { type App, editorInfoField, editorLivePreviewField, type HoverParent, Keymap } from "obsidian";
import { classifyLink, createLinkGlyph, fillPersonPill, type LinkContext, linkContextKey } from "./links";

/** Dispatch to rebuild decorations, e.g. after a note becomes (or stops being) a person. */
export const refreshLinkDecorations = StateEffect.define<null>();

// `[[target|alias]]`, and `[text](target)` for vaults that use markdown links.
const WIKILINK = /(!?)\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/g;
const MDLINK = /(!?)\[([^[\]\n]+)\]\(([^()\n]+)\)/g;
// Syntax nodes whose contents aren't rendered as links.
const RAW_NODE = /code|math|comment|frontmatter/;
// Obsidian's token names for ~~struck~~ text include "strikethrough".
const STRUCK_NODE = /strikethrough/;

interface LinkTarget {
	app: App;
	linktext: string;
	sourcePath: string;
	hoverParent: HoverParent | null;
}

/** Make `el` behave like the link it stands in for: click to open, hover to preview. */
function actAsLink(el: HTMLElement, target: LinkTarget): void {
	el.addEventListener("mousedown", (evt) => {
		if (evt.button !== 0) return;
		evt.preventDefault();
		void target.app.workspace.openLinkText(target.linktext, target.sourcePath, Keymap.isModEvent(evt));
	});
	el.addEventListener("mouseover", (event) => {
		target.app.workspace.trigger("hover-link", {
			event,
			source: "editor",
			hoverParent: target.hoverParent ?? { hoverPopover: null },
			targetEl: el,
			linktext: target.linktext,
			sourcePath: target.sourcePath,
		});
	});
}

class PersonPillWidget extends WidgetType {
	constructor(
		private ctx: Extract<LinkContext, { kind: "person" }>,
		private text: string,
		private target: LinkTarget,
		/** Inside ~~strikethrough~~; Obsidian's strike span doesn't wrap widgets. */
		private struck: boolean,
	) {
		super();
	}

	eq(other: PersonPillWidget): boolean {
		return other.text === this.text && other.struck === this.struck && other.target.linktext === this.target.linktext && linkContextKey(other.ctx) === linkContextKey(this.ctx);
	}

	toDOM(): HTMLElement {
		const el = document.createElement("span");
		fillPersonPill(el, this.ctx, this.text);
		if (this.struck) el.addClass("is-struck");
		actAsLink(el, this.target);
		return el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

class LinkGlyphWidget extends WidgetType {
	constructor(
		private ctx: Extract<LinkContext, { kind: "date" | "place" }>,
		private target: LinkTarget,
	) {
		super();
	}

	eq(other: LinkGlyphWidget): boolean {
		return linkContextKey(other.ctx) === linkContextKey(this.ctx) && other.target.linktext === this.target.linktext;
	}

	toDOM(): HTMLElement {
		const el = createLinkGlyph(this.ctx);
		actAsLink(el, this.target);
		return el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

interface FoundLink {
	from: number;
	to: number;
	/** Range of the text Live Preview keeps visible. */
	textFrom: number;
	textTo: number;
	linktext: string;
}

function findLinks(line: string, offset: number): FoundLink[] {
	const out: FoundLink[] = [];
	for (const m of line.matchAll(WIKILINK)) {
		if (m[1]) continue; // embed
		const from = offset + (m.index ?? 0);
		const to = from + m[0].length;
		const textFrom = m[3] === undefined ? from + 2 : from + 2 + m[2].length + 1;
		out.push({ from, to, textFrom, textTo: to - 2, linktext: m[2] });
	}
	for (const m of line.matchAll(MDLINK)) {
		if (m[1]) continue;
		let target = m[3].trim();
		if (/^[a-z][\w+.-]*:/i.test(target)) continue; // external URL, mailto:, obsidian:// …
		target = target.replace(/^<(.*)>$/, "$1");
		try {
			target = decodeURI(target);
		} catch {
			// Leave undecodable targets as written.
		}
		const from = offset + (m.index ?? 0);
		out.push({ from, to: from + m[0].length, textFrom: from + 1, textTo: from + 1 + m[2].length, linktext: target.replace(/\.md$/, "") });
	}
	return out;
}

function buildDecorations(app: App, view: EditorView): DecorationSet {
	const state = view.state;
	if (!state.field(editorLivePreviewField, false)) return Decoration.none;
	const info = state.field(editorInfoField, false) ?? null;
	const sourcePath = info?.file?.path ?? "";
	const tree = syntaxTree(state);
	const decorations: Range<Decoration>[] = [];

	for (const visible of view.visibleRanges) {
		let pos = visible.from;
		while (pos <= visible.to) {
			const line = state.doc.lineAt(pos);
			for (const link of findLinks(line.text, line.from)) {
				if (link.textFrom >= link.textTo || caretTouches(state, link.from, link.to)) continue;
				const node = tree.resolveInner(link.textFrom, 1).name;
				if (RAW_NODE.test(node)) continue;
				const ctx = classifyLink(app, link.linktext, sourcePath);
				if (!ctx) continue;
				const target: LinkTarget = { app, linktext: link.linktext, sourcePath, hoverParent: info };
				if (ctx.kind === "person") {
					const text = state.sliceDoc(link.textFrom, link.textTo);
					decorations.push(Decoration.replace({ widget: new PersonPillWidget(ctx, text, target, STRUCK_NODE.test(node)) }).range(link.textFrom, link.textTo));
				} else {
					decorations.push(Decoration.widget({ widget: new LinkGlyphWidget(ctx, target), side: 1 }).range(link.textFrom));
				}
			}
			pos = line.to + 1;
		}
	}
	return Decoration.set(decorations, true);
}

function caretTouches(state: EditorState, from: number, to: number): boolean {
	return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

/** The editor extension. Lowest precedence so Obsidian's own link handling wins on any conflict. */
export function linkDecorations(app: App): Extension {
	return Prec.lowest(
		ViewPlugin.fromClass(
			class {
				decorations: DecorationSet;
				constructor(view: EditorView) {
					this.decorations = buildDecorations(app, view);
				}
				update(u: ViewUpdate) {
					const modeChanged = u.startState.field(editorLivePreviewField, false) !== u.state.field(editorLivePreviewField, false);
					const refresh = u.transactions.some((t) => t.effects.some((e) => e.is(refreshLinkDecorations)));
					if (u.docChanged || u.viewportChanged || u.selectionSet || modeChanged || refresh) {
						this.decorations = buildDecorations(app, u.view);
					}
				}
			},
			{ decorations: (v) => v.decorations },
		),
	);
}
