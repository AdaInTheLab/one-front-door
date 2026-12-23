---
purpose: "Reference for OFD's command-line interface — build commands, flags, and what each command produces."
position: "Docs > Reference > CLI"
heading: "CLI Reference"
nav:
  label: "CLI"
  order: 17
description: "One Front Door CLI commands: build, dev, audit, and test. What they do, what they produce, and what they check."
voice: "warm"
schema: "WebPage"
---

<section id="overview" aria-label="Overview">

OFD's CLI is minimal by design. Three commands for your site, one for the framework itself. No flags you need to memorize. The build does the right thing by default.

This page shows them as the `bun run` scripts of this repository. In a project of your own they are the `ofd` command, described next.

</section>

<section id="ofd" aria-labelledby="ofd-heading">

## The ofd command {#ofd-heading}

A project that depends on `one-front-door` gets an `ofd` command. Run it from the project's own directory — the one that holds `ofd.config.js` and `src/pages/`:

```bash
ofd build              # build ./dist; exits 1 if the build is blocked
ofd dev --port 4000    # build, serve, rebuild on change
ofd audit --verbose    # audit the pages already in ./dist
```

The usual place for them is the project's `package.json`:

```json
{
  "scripts": {
    "build": "ofd build",
    "dev": "ofd dev",
    "audit": "ofd audit"
  }
}
```

The same build is available to a script. `outDir` writes somewhere other than `dist/`, which is how a test can build a site without touching the copy being served:

```javascript
import { build, BuildError } from 'one-front-door';

const result = await build({ projectRoot: process.cwd(), outDir: '/tmp/site', quiet: true });
// result.written — how many pages; result.brokenLinks — links that lead nowhere
```

`build` throws a `BuildError` when the build is blocked. The package also exports `auditHTML`, `auditDist`, `formatAuditReport`, `loadProjectRooms`, `renderRooms` and `lookup`, for a server that needs to render a room with live data the way the build would.

</section>

<section id="build" aria-labelledby="build-heading">

## bun run build {#build-heading}

The primary command. Processes all pages, runs the habitability audit, generates wayfinding artifacts, and writes output to `dist/`.

```bash
bun run build
```

**What it does, in order:**

1. Loads `ofd.config.js`
2. Loads the framework's `.ofd` rooms, then your project's `src/rooms/` on top of them
3. Discovers all `.md` files in `src/pages/` (or in the `contentRoots` your config names)
4. For each page: validates frontmatter, processes room directives, parses markdown, applies layout. Pages marked `draft: true` are left out.
5. Runs the 11-point habitability audit on each rendered page
6. If any page fails an error-level check, the build stops — after checking every page, so you see all the failures in one run
7. Writes the pages, then `llms.txt`, `sitemap.xml`, and `habitability.json` (and `rss.xml`, when the site has a notebook)
8. Removes pages a previous build wrote that this one no longer produces
9. Copies `public/` assets to `dist/`
10. Follows every internal link and warns about any that lead to a page or file the build didn't produce

Nothing is written until every page has passed. A blocked build leaves the last good `dist/` exactly as it was.

**Exit codes:**

- `0` — All pages built and habitable
- `1` — Build failed (frontmatter validation error, room error, or habitability audit failure)

In notebook mode a broken entry doesn't fail the build: the entry is skipped, reported, and left out of every index, feed and map. The exit code stays `0`.

**Output:**

```
dist/
├── index.html              # Each page as semantic HTML
├── about/index.html        # Nested paths become directories
├── 404.html                # From src/pages/404.md, if you wrote one
├── llms.txt                # Auto-generated lobby map
├── sitemap.xml             # Auto-generated sitemap
├── habitability.json       # Audit report
└── style.css               # Copied from public/
```

</section>

<section id="dev" aria-labelledby="dev-heading">

## bun run dev {#dev-heading}

Development server. Builds, serves `dist/` at `http://localhost:4177`, and rebuilds when you save.

```bash
bun run dev
bun run dev --port 4000     # or -p 4000
bun run dev --no-watch      # build once, serve, don't watch
```

Runs the full build pipeline on every change — to pages, rooms, layouts, `public/`, the config, and any content roots outside the project. The habitability audit still runs — you see failures in real time, not just at deploy.

When a rebuild is blocked, the server keeps serving the last successful build and the terminal says what to fix. There is no live reload: refresh the browser to see a rebuild.

</section>

<section id="audit" aria-labelledby="audit-heading">

## bun run audit {#audit-heading}

Runs only the habitability audit against the HTML already in `dist/`. Useful for CI/CD pipelines where you want to check habitability without rebuilding, or to check output that was changed after the build.

```bash
bun run audit
bun run audit --verbose     # list every check, not only the problems
```

Reports the same 11 checks as the build, with the same pass/fail semantics, and exits `1` if any page fails. It audits every `.html` file in `dist/` — including hand-written HTML copied in from `public/`, which the build itself never checks.

</section>

<section id="test" aria-labelledby="test-heading">

## bun test {#test-heading}

Runs the framework's own test suite — the validator, the pipeline, the audit, and whole builds of small throwaway projects. Run it after changing anything in `src/lib/`.

```bash
bun test
```

</section>

<section id="project-structure" aria-labelledby="structure-heading">

## Expected Project Structure {#structure-heading}

The CLI expects this layout:

```
your-project/
├── src/
│   ├── pages/          # .md content files (required)
│   ├── rooms/          # .ofd component files (optional)
│   └── layouts/        # HTML layout templates (optional)
│       └── default.html
├── public/             # Static assets, copied to dist/ (optional)
├── ofd.config.js       # Site configuration (optional)
└── dist/               # Build output (generated)
```

The only hard requirement is at least one `.md` page. Without a `src/layouts/default.html` of your own, the framework's built-in layout is used.

</section>
