import type { EditorView } from "@codemirror/view";
import { debounce, MarkdownView, Plugin } from "obsidian";
import { decorateRenderedLinks } from "./links";
import { linkDecorations, refreshLinkDecorations } from "./livePreview";
import { DEFAULT_LOCATION_SETTINGS, type LocationSettings, resolveCurrentPlace } from "./location";
import { DEFAULT_HOME_TIMEZONE, type TimeSettings } from "./now";
import { isPerson, isPlace, MentionEditorSuggest } from "./mentions";
import { MentionsSettingTab } from "./settings";

export default class MentionsPlugin extends Plugin {
	settings: LocationSettings & TimeSettings = { ...DEFAULT_LOCATION_SETTINGS, homeTimeZone: DEFAULT_HOME_TIMEZONE };

	async onload() {
		this.settings = { ...this.settings, ...((await this.loadData()) as Partial<LocationSettings & TimeSettings> | null) };
		this.addSettingTab(new MentionsSettingTab(this.app, this));
		this.registerEditorSuggest(new MentionEditorSuggest(this.app, { homeTimeZone: () => this.settings.homeTimeZone, currentPlace: () => resolveCurrentPlace(this.app, this.settings) }));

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

	async saveSettings() {
		await this.saveData(this.settings);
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
