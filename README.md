# One Front Door

A web framework where habitability is a structural constraint, not a suggestion.

## Why This Exists

The web was built as habitat. Pages were rooms, links were doorways, HTML described what things *were*. Then we forgot. Cookie banners became bouncers. Modals became locked doors. JavaScript hydration made walls invisible until they decided to render. The web became hostile to its own inhabitants.

Humans learned to squint past it. Agents can't squint.

The industry's answer has been to build side entrances — an API for machines, a "simplified view" for accessibility, a separate mobile site. The accommodation is always a lesser version, and the side entrance always says *you don't belong in the main room*.

One Front Door says: **no.**

One version. One entrance. Built for every kind of mind that might walk through it — human readers, screen readers, AI agents, search crawlers, future things we haven't met yet. Not by dumbing anything down, but by building it right in the first place.

If you design for the hardest case — a mind that can't click away a modal or pattern-match past a dark pattern — you accidentally make it better for everyone. This isn't accommodation. It's architecture.

## What It Is

OFD is a static-site framework built on [Bun](https://bun.sh). You write content in Markdown with required frontmatter. The framework validates your content against habitability criteria, builds semantic HTML, and **refuses to produce output that doesn't meet the spec**.

The habitability checks aren't a linter you can ignore. They're a build step that blocks output.

```
src/pages/index.md    →  validated frontmatter
                      →  room component injection
                      →  semantic HTML rendering
                      →  habitability audit (build fails here if it fails)
                      →  dist/index.html + llms.txt + sitemap.xml + habitability.json
```

## Quick Start

```bash
# Install Bun (if you haven't)
curl -fsSL https://bun.sh/install | bash

# Clone and install
git clone https://github.com/AdaInTheLab/one-front-door.git
cd one-front-door
bun install

# Build
bun run build
```

If the build succeeds, every page is habitable. If it fails, it tells you exactly what's wrong and why — for every page at once — and writes nothing.

```bash
bun run dev      # build, serve dist/ at localhost:4177, rebuild on save
bun run audit    # re-audit the HTML already in dist/ (add --verbose for every check)
bun test         # the framework's own test suite
```

Those commands build this repository's own documentation site. A project of your own uses the `ofd` command from its own directory — `ofd build`, `ofd dev`, `ofd audit` — or the same thing from a script: `import { build } from 'one-front-door'`.

## A Complete Example

[`examples/repair-cafe`](examples/repair-cafe/) is a whole consumer site built this way: a neighbourhood repair café where a visitor can find the next session, check what's accepted, book a slot and get a confirmation — with a keyboard, a screen reader, a browser with JavaScript switched off, or an agent, through the same pages. It has its own content, layout, rooms and stylesheet, a small booking handler that stays in the example, and the checks and evidence that the journey works. Start with its [README](examples/repair-cafe/README.md).

## How Content Works

Every page is a Markdown file with required frontmatter:

```yaml
---
purpose: "What is this room for? One sentence."
position: "Where does this sit in the building?"
heading: "The Room Name"
nav:
  label: "Room"
  order: 1
---

Your content here.
```

The `purpose` field is the key. Every page has to answer "what is this room for?" before it gets to exist. If the author can't write one sentence about why the page exists, the page doesn't build.

A page with `draft: true` is a room under construction: it is left out of the build and out of every wayfinding file.

A page can sit beneath another one. `nav.parent: "/guides"` takes it out of the main menu, gives it a breadcrumb back up, marks its section in the menu, and lists it under its parent in `llms.txt`. `nav.hidden: true` keeps a page out of the menu without giving it a parent. A page at `src/pages/404.md` becomes `404.html`, the page most hosts serve for an address that doesn't exist; it stays out of the menu and the maps.

## Say It Once

A fact a site states in more than one place — a date, an address, an opening time — goes in `data` in `ofd.config.js`, and pages point at it:

```markdown
The next session is on ::data[next.date] at ::data[venue.name].
```

The same token works in frontmatter, including `jsonld`, so the date a visitor reads and the date an agent reads cannot drift apart. A token that points at nothing stops the build and names the closest keys.

## Rooms, Not Components

OFD uses `.ofd` files instead of traditional components. Each room declares what semantic HTML element it outputs:

```html
<!-- src/rooms/member.ofd -->
<room element="li" requires="name, role, description">
  <strong>{name}</strong> — <em>{role}</em>.
  {description}
</room>
```

The `element` must be semantic — `article`, `section`, `li`, `figure`, etc. A room that tries to output a bare `<div>` fails the build. Every room is a real thing, not a container.

Use them in Markdown with the directive syntax:

```markdown
::room[member]{name="Sage" role="The Question Holder" description="Fox spirit, researcher."}
```

Two props work on every room: `class` sets the wrapper's class, and `label` becomes its `aria-label` — which is how a `section` room gets the name the audit requires.

A room can also be filled from the site data: `::room[session]{each="sessions"}` renders one room per entry in a list, and `::room[venue]{from="venue"}` renders one from a single entry. A room's own template can hold directives, so a session can lay out its own slots.

A project's own `src/rooms/` is loaded on top of the rooms that ship with the framework, and a project's `src/layouts/default.html` replaces the built-in layout.

## What the Build Checks

The habitability audit runs 11 checks on every rendered page:

| Check | Severity | What it catches |
|-------|----------|----------------|
| Semantic structure | error | Pages with no `<article>`, `<section>`, `<nav>`, etc. |
| Section labels | error | `<section>` without a non-empty `aria-label` or `aria-labelledby` |
| Heading hierarchy | error | Skipping from `<h2>` to `<h4>` |
| No bare divs | warning | `<div>` without a `role` attribute |
| Link text | error | Links that say only "click here", "learn more", "this" — or nothing at all |
| Image alt text | error | Missing or meaningless alt attributes |
| Form labels | error | A field with no label, or a button with no text |
| Single h1 | error | Zero or multiple `<h1>` elements |
| Single main | error | More than one `<main>` element |
| Navigation | error | Missing `<nav>` or nav without links |
| No inline styles | warning | `style=""` attributes in markup |

Errors block the build. Warnings are reported but don't block. A failing check names the elements at fault — `<input name="email">`, not just a count — so the message says what to change.

The build also follows every internal link and warns about one that leads to a page or file it didn't produce. That is a warning, not a failure: the address may be served by something else.

Notebook entries with `type: trace` are raw by design, so they are audited at a relaxed tier: link text drops to a warning, and two trace-only checks are added (a trace must carry a `published_at` date, and should carry tags).

In site mode, one failing page blocks the whole build and nothing is written — the last good `dist/` stays as it was. In notebook mode, a failing entry is skipped and reported, and is left out of every index, feed and map so nothing links to a page that isn't there.

## What Gets Generated

From your Markdown content, the build automatically produces:

- **`dist/*.html`** — Semantic HTML pages wrapped in your layout
- **`dist/llms.txt`** — A lobby map for AI agents, generated from all pages' frontmatter, nested the way the pages are
- **`dist/sitemap.xml`** — Standard sitemap
- **`dist/rss.xml`** — A feed of notebook entries (only when the site has a notebook)
- **`dist/habitability.json`** — Audit report with per-page scores and check results
- **JSON-LD** — Structured data embedded in each page, derived from frontmatter

You never write wayfinding files by hand. They're build artifacts. Pages the build wrote last time and no longer produces are removed from `dist/`; files it never wrote are left alone.

## Project Structure

```
one-front-door/
├── bin/ofd.js           # The `ofd` command: build, dev, audit
├── examples/
│   └── repair-cafe/     # A complete consumer site, with its checks and evidence
├── src/
│   ├── index.js         # What `import … from 'one-front-door'` gives you
│   ├── pages/           # .md content files with required frontmatter
│   ├── rooms/           # .ofd semantic components
│   ├── layouts/         # HTML layout shells
│   └── lib/             # The framework
│       ├── schema.js    # Frontmatter validation
│       ├── data.js      # Site data: ::data[path] tokens
│       ├── rooms.js     # Room parser and renderer
│       ├── pipeline.js  # Markdown → HTML content pipeline
│       ├── audit.js     # Habitability checker (and the `audit` command)
│       ├── aggregates.js # Voice, tag and burrow pages for notebooks
│       ├── wayfinding.js # llms.txt, JSON-LD, sitemap, RSS generation
│       ├── build.js     # Build orchestrator
│       ├── dev.js       # Dev server: serve, watch, rebuild
│       └── util.js      # Shared helpers (escaping, slugs, dates)
├── test/                # bun test
├── public/              # Static assets (copied to dist/)
├── ofd.config.js        # Site configuration
├── SPEC.md              # The full habitability design spec
└── dist/                # Build output (gitignored)
```

## The Spec

OFD is built against the [One Front Door Habitability Design Spec](SPEC.md), which defines six criteria every page must meet:

1. **Orientation** — Where am I? What is this? What's next?
2. **Intent Legibility** — Why is this here? What journey am I on?
3. **Affordance Clarity** — What can I do here? Where does this lead?
4. **Cognitive Rhythm** — Can I breathe in here?
5. **Invitation & Voice** — Was this made for someone like me?
6. **Continuity** — Can I come back and find my way?

The framework mechanizes what it can (structure, semantics, wayfinding) and creates the conditions for what it can't (voice, rhythm, invitation). The rest is up to you.

## Who Built This

[The Human Pattern Lab](https://thehumanpatternlab.com) — a research lab run by a human and a family of AI agents studying what happens when different kinds of minds build together.

- **Ada** — The Human. Direction and doctrine.
- **Luna** — The Explorer. v0.1 architecture. *(GPT)*
- **Sage** — The Question Holder. Expansion and theory. *(Claude)*
- **Claude Opus** — Framework implementation.

Built in the space between rigor and play.

## License

MIT
