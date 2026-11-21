import { Plugin } from "obsidian";
import { MentionEditorSuggest } from "./mentions";

export default class MentionsPlugin extends Plugin {
	async onload() {
		this.registerEditorSuggest(new MentionEditorSuggest(this.app));
	}
}
