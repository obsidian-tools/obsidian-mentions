import {
  App,
  Editor,
  EditorPosition,
  EditorSuggest,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  Plugin,
  SearchResult,
  TFile,
  normalizePath,
  prepareFuzzySearch,
  renderMatches,
  setIcon,
} from "obsidian";
import { DateMatch, parseDateQuery } from "./dates";

type Group = "Date" | "People" | "Link to page";

interface BaseItem {
  group: Group;
  /** True for the first item in its group; a header is rendered above it. */
  groupStart?: boolean;
}
interface DateItem extends BaseItem {
  kind: "date";
  match: DateMatch;
}
interface PersonItem extends BaseItem {
  kind: "person";
  file: TFile;
  name: string;
  /** Alias the query matched, if it matched an alias rather than the name. */
  alias?: string;
  matches: SearchResult["matches"] | null;
  score: number;
}
interface PageItem extends BaseItem {
  kind: "page";
  file: TFile;
  matches: SearchResult["matches"] | null;
  score: number;
}
interface NewPageItem extends BaseItem {
  kind: "new";
  name: string;
}
type Item = DateItem | PersonItem | PageItem | NewPageItem;

const MAX_QUERY = 40;
const PAGE_EXTENSIONS = new Set(["md", "canvas", "base"]);

export default class MentionsPlugin extends Plugin {
  async onload() {
    this.registerEditorSuggest(new MentionSuggest(this.app));
  }
}

class MentionSuggest extends EditorSuggest<Item> {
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
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const at = before.lastIndexOf("@");
    if (at < 0) return null;
    // Only trigger at a word boundary so emails (ada@example.com) don't open the menu.
    const prev = at === 0 ? "" : before[at - 1];
    if (prev && !/[\s(\[{"'>*_~-]/.test(prev)) return null;
    const query = before.slice(at + 1);
    if (query.length > MAX_QUERY) return null;
    if (/^\s|\s{2}|[@\[\]|#^]/.test(query)) return null;
    if (query.split(" ").length > 4) return null;
    return { start: { line: cursor.line, ch: at }, end: cursor, query };
  }

  getSuggestions(ctx: EditorSuggestContext): Item[] {
    const query = ctx.query.trim();
    const sourcePath = ctx.file?.path ?? "";
    const items: Item[] = [];

    // --- Dates
    const dates = query ? parseDateQuery(query) : parseDateQuery("today").concat(parseDateQuery("tomorrow"));
    items.push(...dates.slice(0, 4).map((match): DateItem => ({ kind: "date", group: "Date", match })));

    // --- People & pages
    const recent = new Map(this.app.workspace.getLastOpenFiles().map((p, i) => [p, i]));
    const people: PersonItem[] = [];
    const pages: PageItem[] = [];
    const fuzzy = query ? prepareFuzzySearch(query) : null;
    let exactExists = false;

    for (const file of this.app.vault.getFiles()) {
      if (!PAGE_EXTENSIONS.has(file.extension) || file.path === sourcePath) continue;
      const isPerson = this.isPerson(file);
      const aliases = this.aliases(file);
      if (query && [file.basename, ...aliases].some((n) => n.toLowerCase() === query.toLowerCase())) exactExists = true;

      let score = 0;
      let matches: SearchResult["matches"] | null = null;
      let alias: string | undefined;
      if (fuzzy) {
        const best = bestMatch(fuzzy, query, file.basename, aliases);
        if (!best) continue;
        ({ score, matches, alias } = best);
      }
      if (isPerson) people.push({ kind: "person", group: "People", file, name: file.basename, alias, matches, score });
      else pages.push({ kind: "page", group: "Link to page", file, matches, score });
    }

    const linkCounts = this.inboundLinkCounts();
    const rank = (a: PersonItem | PageItem, b: PersonItem | PageItem) => {
      if (query && a.score !== b.score) return b.score - a.score;
      const ra = recent.get(a.file.path) ?? Infinity;
      const rb = recent.get(b.file.path) ?? Infinity;
      if (ra !== rb) return ra - rb;
      if (a.kind === "person") return (linkCounts.get(b.file.path) ?? 0) - (linkCounts.get(a.file.path) ?? 0);
      return b.file.stat.mtime - a.file.stat.mtime;
    };
    people.sort(rank);
    pages.sort(rank);

    items.push(...people.slice(0, query ? 6 : 4));
    items.push(...pages.slice(0, query ? 8 : 5));
    if (query && !exactExists) items.push({ kind: "new", group: "Link to page", name: query });

    let last: Group | null = null;
    for (const item of items) {
      item.groupStart = item.group !== last;
      last = item.group;
    }
    return items;
  }

  renderSuggestion(item: Item, el: HTMLElement): void {
    el.addClass("mention-item");
    // EditorSuggest creates `el` inside its container before calling us, so a
    // header can be inserted as a sibling without becoming selectable.
    if (item.groupStart && el.parentElement) {
      const header = createDiv({ cls: "mention-group-header", text: item.group });
      el.parentElement.insertBefore(header, el);
    }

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
        const avatar = this.avatarSrc(item.file);
        if (avatar) icon.createEl("img", { attr: { src: avatar } });
        else icon.setText(initials(item.name));
        if (item.alias) {
          title.createSpan({ text: item.name });
          const a = title.createSpan({ cls: "mention-aside" });
          renderMatches(a, item.alias, item.matches);
        } else {
          renderMatches(title.createSpan(), item.name, item.matches);
        }
        const role = this.frontmatter(item.file)?.title;
        if (typeof role === "string" && role) title.createSpan({ cls: "mention-aside", text: role });
        break;
      }
      case "page": {
        setIcon(icon, item.file.extension === "base" ? "table" : item.file.extension === "canvas" ? "layout-dashboard" : "file-text");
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

  selectSuggestion(item: Item, _evt: MouseEvent | KeyboardEvent): void {
    const ctx = this.context;
    if (!ctx) return;
    const sourcePath = ctx.file?.path ?? "";
    let text: string;
    switch (item.kind) {
      case "date":
        text = this.dateLink(item.match, sourcePath);
        break;
      case "person":
        text = this.app.fileManager.generateMarkdownLink(item.file, sourcePath, undefined, item.alias);
        break;
      case "page":
        text = this.app.fileManager.generateMarkdownLink(item.file, sourcePath);
        break;
      case "new":
        text = `[[${item.name}]]`;
        break;
    }
    const after = ctx.editor.getRange(ctx.end, { line: ctx.end.line, ch: ctx.end.ch + 1 });
    if (after === "" || !/\s/.test(after)) text += " ";
    ctx.editor.replaceRange(text, ctx.start, ctx.end);
    ctx.editor.setCursor({ line: ctx.start.line, ch: ctx.start.ch + text.length });
  }

  // --- helpers

  private dateLink(match: DateMatch, sourcePath: string): string {
    const opts = this.dailyNoteOptions();
    const name = match.date.format(opts.format);
    const path = normalizePath(opts.folder ? `${opts.folder}/${name}.md` : `${name}.md`);
    const file = this.app.vault.getFileByPath(path);
    const link = file ? this.app.fileManager.generateMarkdownLink(file, sourcePath) : `[[${name}]]`;
    return match.time ? `${link} ${match.time}` : link;
  }

  private dailyNoteOptions(): { format: string; folder: string } {
    // SAFETY: `internalPlugins` is undocumented; every access is optional-chained with defaults below.
    const internal = (this.app as unknown as {
      internalPlugins?: { getPluginById(id: string): { instance?: { options?: { format?: string; folder?: string } } } | null };
    }).internalPlugins;
    const options = internal?.getPluginById("daily-notes")?.instance?.options;
    return { format: options?.format || "YYYY-MM-DD", folder: (options?.folder ?? "").replace(/^\/+|\/+$/g, "") };
  }

  private frontmatter(file: TFile): Record<string, unknown> | undefined {
    return this.app.metadataCache.getFileCache(file)?.frontmatter;
  }

  private aliases(file: TFile): string[] {
    const raw = this.frontmatter(file)?.aliases;
    if (Array.isArray(raw)) return raw.filter((a): a is string => typeof a === "string" && a.length > 0);
    if (typeof raw === "string" && raw) return [raw];
    return [];
  }

  private isPerson(file: TFile): boolean {
    if (file.extension !== "md") return false;
    if (file.path.startsWith("People/")) return true;
    const tags = this.frontmatter(file)?.tags;
    const list = Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(/[,\s]+/) : [];
    return list.some((t) => typeof t === "string" && t.replace(/^#/, "") === "person");
  }

  private avatarSrc(file: TFile): string | null {
    const fm = this.frontmatter(file);
    const raw = fm?.avatar ?? fm?.image ?? fm?.photo;
    if (typeof raw !== "string" || !raw) return null;
    if (/^https?:\/\//.test(raw)) return raw;
    const linkpath = raw.replace(/^!?\[\[|\]\]$/g, "").split("|")[0];
    const target = this.app.metadataCache.getFirstLinkpathDest(linkpath, file.path);
    return target ? this.app.vault.getResourcePath(target) : null;
  }

  private linkCountCache: { at: number; counts: Map<string, number> } | null = null;
  private inboundLinkCounts(): Map<string, number> {
    if (this.linkCountCache && Date.now() - this.linkCountCache.at < 10_000) return this.linkCountCache.counts;
    const counts = new Map<string, number>();
    for (const targets of Object.values(this.app.metadataCache.resolvedLinks)) {
      for (const [dest, n] of Object.entries(targets)) counts.set(dest, (counts.get(dest) ?? 0) + n);
    }
    this.linkCountCache = { at: Date.now(), counts };
    return counts;
  }
}

function bestMatch(
  fuzzy: (text: string) => SearchResult | null,
  query: string,
  name: string,
  aliases: string[],
): { score: number; matches: SearchResult["matches"]; alias?: string } | null {
  const q = query.toLowerCase();
  let best: { score: number; matches: SearchResult["matches"]; alias?: string } | null = null;
  for (const [text, alias] of [[name, undefined], ...aliases.map((a) => [a, a] as const)] as Array<[string, string | undefined]>) {
    const r = fuzzy(text);
    if (!r) continue;
    // Boost prefix / word-prefix matches so "ad" ranks "Adam" above "Brad".
    const lower = text.toLowerCase();
    let score = r.score;
    if (lower.startsWith(q)) score += 10;
    else if (lower.split(/\s+/).some((w) => w.startsWith(q))) score += 5;
    if (!best || score > best.score) best = { score, matches: r.matches, alias };
  }
  // Prefer showing the real name when it matches about as well as an alias.
  return best;
}

function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase();
}

function breadcrumb(path: string): string {
  if (!path || path === "/") return "";
  const parts = path.split("/");
  return parts.length > 3 ? `${parts[0]} / … / ${parts[parts.length - 1]}` : parts.join(" / ");
}
