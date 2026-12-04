# Mentions

Notion-style `@` mentions for [Obsidian](https://obsidian.md): type `@` to link a date, a person, a place, or a page, and see person, place and date links rendered with context.

## Features

- **`@` menu** in any editor. Type `@` followed by a query and pick from four groups:
  - **Date**: natural language like `@today`, `@tomorrow`, `@next tuesday`, `@in 2 weeks`, `@mar 3`, `@2026-03-03`, with an optional time (`@friday 3pm`). `@now` inserts today's daily-note link plus the current time (e.g. `[[2026-03-03]] 3:05pm`), captured when you pick it. When your device is in a different UTC offset than your **Home timezone** setting (default America/New_York), the time gets a zone suffix, e.g. `3:05pm PST`; this also applies to typed times like `@friday 3pm`. Inserts a link to the matching daily note, using your Daily notes format and folder.
  - **People**: notes that are people (see below), matched by name or alias.
  - **Places**: notes that are places (see below), matched by name or alias, with their address underneath, plus **Current location** (`@here`, `@location`, `@current`).
  - **Link to page**: fuzzy search over notes, canvases and bases, or create a new page.
- **Person links render as pills** with an avatar, in Live Preview and in reading view.
- **Daily-note links get a calendar icon**, with the full date as a tooltip.
- **Place links get a map-pin icon**, with the address (or coordinates) as a tooltip.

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

## Places

A note counts as a place if it is in a top-level `Places/` folder, or has `place` in its frontmatter `tags`. A note that is both a person and a place is treated as a person.

```yaml
---
tags: [place]
aliases: [Blue Bottle]
location: [37.8044, -122.2712]   # [lat, lng], the Map View plugin's format
address: 300 Webster St, Oakland, CA
---
```

`address` is shown in the menu and as the link tooltip; without it, the `location` coordinates are shown.

### Current location

Pick **Current location** in the `@` menu (type `@here`) to link the place you're at:

1. Obsidian asks the device for your position (`navigator.geolocation`, on desktop and mobile). A "Locating…" notice shows while it waits.
2. If a place note with `location` coordinates is within the match radius (150 m by default), it links that note.
3. Otherwise it looks up the address with [OpenStreetMap Nominatim](https://nominatim.org/) and opens a short prompt with a suggested name (for example "Blue Bottle Coffee, Oakland" or "Via Roma 5, Roma"). Press Enter to create `Places/<name>.md` with `tags: [place]`, `location` and `address`, and link it. Press Esc to cancel; nothing is inserted.

If the device can't locate you (no permission, or a timeout), a notice explains how to allow it, and the plugin falls back to an approximate, city-level position from your IP address. That place is labelled "approximate", is never matched to a nearby place note, and its note gets `approximate: true`.

**macOS desktop:** turn on Obsidian in **System Settings → Privacy & Security → Location Services**, then quit and reopen Obsidian. Until then, location requests time out silently. Use **Settings → Mentions → Test** to check.

**Privacy:** the network is only used after you pick Current location: one Nominatim request (at most one per second, cached for the session), plus a [get.geojs.io](https://www.geojs.io/) request only if the device can't locate you. Turn off **Network lookups** to keep everything on the device; you then get coordinates only.

## Settings

- **Test location access**: asks for your position and shows the coordinates and accuracy, or the error.
- **Match radius**: how close (in meters) an existing place note must be to be linked instead of creating a new one. Default 150.
- **Network lookups**: address lookup and the IP fallback for Current location. On by default.

Links follow your vault's link settings (wikilinks or Markdown links), and dates follow the core **Daily notes** plugin's format and folder (default `YYYY-MM-DD` in the vault root).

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
npm test        # unit tests (node --test)
```

To try it in a vault, symlink or copy this folder into `<vault>/.obsidian/plugins/mentions/`. The `.hotreload` file lets the [Hot Reload](https://github.com/pjeby/hot-reload) plugin pick up changes automatically.

## License

[MIT](LICENSE)
