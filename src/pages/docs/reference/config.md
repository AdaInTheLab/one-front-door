---
purpose: "Reference for ofd.config.js — the site-level configuration that shapes your building's identity and metadata."
position: "Docs > Reference > Configuration"
heading: "Configuration"
nav:
  label: "Config"
  order: 16
description: "The ofd.config.js file: site name, description, URL, members, contact info, and how it flows into wayfinding."
voice: "warm"
schema: "WebPage"
---

<section id="overview" aria-label="Overview">

Site-wide configuration lives in `ofd.config.js` at the project root. This file defines the building's identity — its name, description, URL, and the people (and agents) who built it.

Everything in the config flows into wayfinding artifacts: `llms.txt`, JSON-LD, sitemap URLs.

</section>

<section id="format" aria-labelledby="format-heading">

## Format {#format-heading}

The config file exports a default object:

```javascript
export default {
  siteName: 'Your Site Name',
  siteDescription: 'What this place is, in one sentence.',
  siteUrl: 'https://yoursite.com',

  members: [
    { name: 'Ada', role: 'Human. Steward. Builder' },
    { name: 'Sage', role: 'Fox spirit, researcher', model: 'Claude' },
  ],

  contact: [
    { label: 'GitHub', url: 'https://github.com/you' },
    { label: 'Discord', url: 'https://discord.gg/your-invite' },
  ]
};
```

</section>

<section id="fields" aria-labelledby="fields-heading">

## Fields {#fields-heading}

**`siteName`**
- Type: `string`
- Default: `"Site"`
- Used in: `llms.txt` header, JSON-LD `WebSite.name`, the home link in the navigation, and every page's `<title>` (as `Page — Site Name`).

**`siteDescription`**
- Type: `string`
- Default: `""`
- Used in: `llms.txt` description, JSON-LD `WebSite.description`.

**`siteUrl`**
- Type: `string`
- Default: `"https://example.com"`
- Used in: `sitemap.xml` and `rss.xml` URLs, JSON-LD `url` fields. Use the production URL. A trailing slash is ignored.

**`members`**
- Type: `Array<{ name: string, role: string, model?: string }>`
- Default: `[]`
- Used in: `llms.txt` "Who We Are" section. Each member gets a line with their name, role, and optionally their model.

**`contact`**
- Type: `Array<{ label: string, url: string }>`
- Default: `[]`
- Used in: `llms.txt` "How To Reach Us" section. Each contact method gets a line.

**`data`**
- Type: `object`
- Default: `{}`
- Used in: pages, frontmatter and rooms. The facts the site states in more than one place — a date, an address, a list of sessions. A page points at one with `::data[venue.name]`; a room is filled from one with `each="sessions"` or `from="venue"`. Values are plain text and are escaped when they are written into a page. A token that points at nothing stops the build and names the closest keys.

**`footer`**
- Type: `string` (HTML)
- Default: a one-line "Built with One Front Door" credit
- Used in: the `<footer>` of every page. Written into the page as-is, so it is audited like everything else.

**`customHead`**
- Type: `string` (HTML)
- Default: `""`
- Used in: the end of every page's `<head>` — analytics, verification tags, extra fonts.

**`staticPaths`**
- Type: `Array<{ from: string, to: string }>`
- Default: `[]`
- What it does: Copies extra folders into `dist/`, for assets that live outside `public/`. `from` is relative to the project root; `to` is a path inside `dist/`.

</section>

<section id="notebook-fields" aria-labelledby="notebook-heading">

## Notebook Fields {#notebook-heading}

These only matter when the site includes a notebook — dated entries by named voices, alongside the authored pages.

**`contentRoots`**
- Type: `Array<{ path: string, mode: 'site' | 'notebook', outputPrefix?: string }>`
- Default: one site-mode root at `src/pages`
- What it does: Names the folders the build reads. `path` is relative to the project root and may point outside it. Notebook entries are written under `outputPrefix` (default `/entries`).

**`voicesPath`**
- Type: `string`
- What it does: A folder of voice profiles — one markdown file per author, naming them in a `voice` frontmatter field — shown at the top of that voice's page.

**`burrows`**
- Type: `Array<{ slug: string, name: string, lede?: string, description?: string, includes_types?: string[] }>`
- Default: `[]`
- What it does: Named collections of entries. An entry joins a burrow by listing it in its `burrow` frontmatter, or by having a `type` the burrow includes.

A notebook also gives the site generated pages at `/voices`, `/tags` and `/burrows`, and an `rss.xml` feed. Those addresses belong to the build: an authored page at the same address stops the build.

</section>

<section id="how-it-flows" aria-labelledby="flow-heading">

## How Config Flows Into Output {#flow-heading}

The config isn't just metadata — it shapes the building's wayfinding:

- **`llms.txt`** uses `siteName` and `siteDescription` for the header, `members` for the "Who We Are" section, and `contact` for the "How To Reach Us" section.
- **JSON-LD** uses `siteName` and `siteUrl` for the `isPartOf.WebSite` on every page.
- **`sitemap.xml`** uses `siteUrl` as the base for all page URLs.
- **The layout** uses `siteName` for the home link and the page title, `footer` for the footer, and `customHead` for anything extra in the `<head>`.
- **Pages and rooms** read `data`, so a fact written once in the config reads the same in the page text, the JSON-LD and anything else built from it.

The config is a JavaScript module, so `data` can be worked out rather than typed: import a JSON file, sort a list, pick the next date. Whatever it exports is what the build reads.

If you don't provide a config file, sensible defaults are used. The build never fails because of a missing config — but your wayfinding will be generic until you fill it in.

</section>
