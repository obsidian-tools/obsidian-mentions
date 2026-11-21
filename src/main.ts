import {
	type App,
	type Editor,
	type EditorPosition,
	EditorSuggest,
	type EditorSuggestContext,
	type EditorSuggestTriggerInfo,
	Plugin,
	type TFile,
} from "obsidian";
import {
	createMentionHeader,
	findMentionTrigger,
	getMentionItems,
	type MentionItem,
	mentionText,
	renderMentionItem,
} from "./mentions";

export default class MentionsPlugin extends Plugin {
	async onload() {
		this.registerEditorSuggest(new MentionSuggest(this.app));
	}
}

class MentionSuggest extends EditorSuggest<MentionItem> {
	constructor(app: App) {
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

	onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
		const hit = findMentionTrigger(editor.getLine(cursor.line).slice(0, cursor.ch));
		if (!hit) return null;
		return { start: { line: cursor.line, ch: hit.start }, end: cursor, query: hit.query };
	}

	getSuggestions(ctx: EditorSuggestContext): MentionItem[] {
		return getMentionItems(this.app, ctx.query, ctx.file?.path ?? "");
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
		let text = mentionText(this.app, item, ctx.file?.path ?? "");
		const after = ctx.editor.getRange(ctx.end, { line: ctx.end.line, ch: ctx.end.ch + 1 });
		if (!/\s/.test(after)) text += " ";
		ctx.editor.replaceRange(text, ctx.start, ctx.end);
		ctx.editor.setCursor({ line: ctx.start.line, ch: ctx.start.ch + text.length });
	}
}
