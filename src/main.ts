import type { EditorView } from "@codemirror/view";
import { debounce, MarkdownView, Plugin } from "obsidian";
import { decorateRenderedLinks } from "./links";
import { linkDecorations, refreshLinkDecorations } from "./livePreview";
import { isPerson, isPlace, MentionEditorSuggest } from "./mentions";

export default class MentionsPlugin extends Plugin {
	async onload() {
		this.registerEditorSuggest(new MentionEditorSuggest(this.app));

		// Person, place and date links get their own presentation, in Live Preview and reading view.
		this.registerEditorExtension(linkDecorations(this.app));
		this.registerMarkdownPostProcessor((el, ctx) => decorateRenderedLinks(this.app, el, ctx.sourcePath));

		// A note gaining or losing `#person`/`#place` (or an avatar or address) changes how links to it look.
		const refreshEditors = debounce(() => this.refresh(false), 300, true);
		const refreshAll = debounce(() => this.refresh(true), 300, true);
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				// Re-rendering reading views is heavier, so only do it when a person or place changed.
				if (isPerson(this.app, file) || isPlace(this.app, file)) refreshAll();
				else refreshEditors();
			}),
		);
	}

	private refresh(reading: boolean) {
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (!(leaf.view instanceof MarkdownView)) return;
			if (reading && leaf.view.getMode() === "preview") leaf.view.previewMode.rerender(true);
			// SAFETY: `editor.cm` is Obsidian's undocumented CodeMirror 6 view; optional-chained so its absence is a no-op.
			const cm = (leaf.view.editor as unknown as { cm?: EditorView }).cm;
			cm?.dispatch({ effects: refreshLinkDecorations.of(null) });
		});
	}
}
