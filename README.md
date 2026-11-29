# Mentions

Notion-style `@` mentions for [Obsidian](https://obsidian.md): type `@` to link a date, a person, or a page, and see person and date links rendered with context.

## Features

- **`@` menu** in any editor. Type `@` followed by a query and pick from three groups:
  - **Date**: natural language like `@today`, `@tomorrow`, `@next tuesday`, `@in 2 weeks`, `@mar 3`, `@2026-03-03`, with an optional time (`@friday 3pm`). Inserts a link to the matching daily note, using your Daily notes format and folder.
  - **People**: notes that are people (see below), matched by name or alias.
  - **Link to page**: fuzzy search over notes, canvases and bases, or create a new page.
- **Person links render as pills** with an avatar, in Live Preview and in reading view.
- **Daily-note links get a calendar icon**, with the full date as a tooltip.

The menu only opens at a word boundary, so typing an email address like `ada@example.com` won't trigger it.

## People

A note counts as a person if it is in a top-level `People/` folder, or has `person` in its frontmatter `tags`:

```yaml
---
tags: [person]
aliases: [Ada]
avatar: https://example.com/ada.png   # or [[ada.png]], or a vault path
---
```

The avatar comes from the `avatar`, `image` or `photo` frontmatter field. Without one, the person's initial is shown on a color derived from their name.

## Settings

There are no plugin settings. Links follow your vault's link settings (wikilinks or Markdown links), and dates follow the core **Daily notes** plugin's format and folder (default `YYYY-MM-DD` in the vault root).

## Installation

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release.
2. Copy them to `<your vault>/.obsidian/plugins/mentions/`.
3. Reload Obsidian and enable **Mentions** under Settings → Community plugins.

### With BRAT

Add `obsidian-tools/obsidian-mentions` in [BRAT](https://github.com/TfTHacker/obsidian42-brat).

## Development

```sh
npm install
npm run dev     # watch mode, writes main.js
npm run build   # type-check and production build
```

To try it in a vault, symlink or copy this folder into `<vault>/.obsidian/plugins/mentions/`. The `.hotreload` file lets the [Hot Reload](https://github.com/pjeby/hot-reload) plugin pick up changes automatically.

## License

[MIT](LICENSE)
