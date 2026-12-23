# Friction record

What building the café site asked of One Front Door, where the framework got in the way, and what changed. Each entry was reproduced with a small throwaway project before anything was changed, and each change has a regression test in the framework's own suite (`bun test` at the top of the repository).

Café-specific behaviour (bookings, slots, the desk) stayed in the example. Only things any consumer site would hit went into the framework.

## Changed in the framework

| # | What the café needed | Where the framework got in the way | What changed | How it was verified |
| --- | --- | --- | --- | --- |
| F1 | Thirteen pages, five of them in the menu. "Lamps and lighting" belongs under "What we fix", not beside it. | Every page went into one flat menu. `nav.parent` was documented but ignored. A child page marked both itself and the home link as the current page. | `nav.parent` is the address of the page above. A child leaves the menu, its section is marked `aria-current="true"`, and only the page itself is `aria-current="page"`. `nav.hidden` keeps a page out of the menu without a parent. `llms.txt` is nested the same way. | `test/build.test.js`, "pages beneath other pages" (6 tests). Café: `test/site.test.js`, and journey B in the browser checks reads the marked section. |
| F2 | Someone who lands on `/what-we-fix/lamps` from a link has to be able to tell where they are. | No breadcrumb, and no layout slot to put one in. | Pages with a parent get a breadcrumb trail, placed by a `{breadcrumbs}` slot in the layout. | `test/build.test.js`, "breadcrumbs follow the chain of parents, however deep". Tester B placed the page from the breadcrumb "within a few seconds". |
| F3 | The session date, the hall and its address appear on ten pages, in the footer and in the JSON-LD. They must not disagree. | No shared data. Each fact had to be typed into every page and every `jsonld` block. | `data` in `ofd.config.js`; `::data[path]` in page text and frontmatter; rooms filled with `each="…"` and `from="…"`; nested room directives; `fieldset` as a room element. A token that points at nothing blocks the build and names the closest keys. | `test/data.test.js` (13 tests); `test/rooms.test.js`, "rooms filled from site data"; `test/build.test.js`, "site data". Café: `bun run check` compares every page and the JSON-LD against the seed. |
| F4 | A booking form that the build would refuse to ship if a field had no label. | A page with an unlabelled `<input>` scored 100. The audit did not look at forms. | New `form-labels` check (error level): every field needs a label, every button needs text. | `test/audit.test.js`, "form controls" (3 tests); the invalid fixture below. |
| F5 | A not-found page that a static host will actually serve. | `src/pages/404.md` was written to `/404/index.html` and listed in the menu, `llms.txt` and the sitemap. | It is written to `404.html` and left out of the menu and the maps. | `test/build.test.js`, "the not-found page". |
| F6 | To build from the café's own folder, as any consumer would. | No command and no package entry point: the only way in was `bun src/lib/build.js` from inside the framework. | `ofd build`, `ofd dev`, `ofd audit` (`bin/ofd.js`), and `import { build } from 'one-front-door'` (`src/index.js`). | `test/gate.test.js`, "the ofd command". Clean-checkout run: see the evidence report. |
| F7 | When the gate stops a build, the author has to know what to change. | Messages counted problems ("2 images without alt text") without saying which elements. | Failing checks name the elements, `<input name="email">`, and say what to add. | `test/audit.test.js`, "reports that say what to change"; `test/gate.test.js` checks the error names the page and the field. |
| F9 | A list of time slots, each with a `label` such as "10:00am", filled from data. | The slot's `label` also became the wrapper's `aria-label`, so each list item announced the time twice and hid its "booked" text. Found by reading the built HTML. | For a room filled from data, `class` and `label` on the wrapper come from the directive only. | `test/rooms.test.js`, "a data entry's own label fills {label} without naming the wrapper". |
| F10 | To publish `habitability.json` with the site, as the docs suggest. | The report recorded each page's full path on the build machine (`C:\Users\…`). | Paths in the report are relative to the project, with forward slashes. Content kept outside the project, such as a notebook's entries in another repository, is named by its content folder (`notes/first.md`). | `test/build.test.js`, "the published report names sources relative to the project, not the machine" and "content kept outside the project is named by its folder, not by the way there". The second came from the notebook build: the first version of this fix wrote `../../../…` for it. |
| F11 | To test the built site while a copy of it is being served. | `build()` could only write to `<project>/dist`, so the test run replaced the files under the running desk. | `build({ outDir })`. | `test/build.test.js`, "outDir builds the project somewhere else and leaves dist/ alone". The café's tests and browser checks both build this way. |

Also added while there: the build follows internal links and warns about any that lead to a page or file it did not produce (`result.brokenLinks`). It first earned its keep by flagging the café's missing `/style.css` before the stylesheet was written.

## The gate, shown failing

`test/fixtures/unlabelled-form/` in the framework is a two-page site. Its home page is fine. Its sign-up page has an email field and a menu with no labels, a button with no text and an image with no alt text. `test/gate.test.js` builds it both ways:

- `build()` throws, nothing is written, and the error names `src/pages/signup.md`, the `form-labels` and `image-alt` checks, and each element: `<input name="email">`, `<select name="frequency">`, `<button type="submit">`, `<img src="/envelope.png">`. It does not mention the page that passed.
- `ofd build` exits with status 1 and prints the same report.

The café keeps the gate on: its own build runs the same audit, and `test/site.test.js` fails if any page drops below it.

## Noticed, not changed

| # | What was noticed | Why it was left |
| --- | --- | --- |
| F8 | The framework's own rooms (`member`, `work-layer`) are loaded into every project. | Harmless here, and the notebook consumer relies on them. Changing it would break an existing contract for no gain to this site. |
| — | The documentation site links to six addresses it does not build: three icons its layout asks for (`/favicon.png`, `/favicon-32.png`, `/apple-touch-icon.png`) and three pages linked from its home page (`/research/literacy-gap`, `/research/sovereignty-and-relationship`, `/research/book-of-loaf`). | All six were there before this work. The new link warning lists them on every build; the pages and icons are not mine to invent. |
| — | A page can only have a breadcrumb if it has a parent, so the café's “Your booking” page sits under “Book a slot”. One tester read that as being in the new-booking flow for a moment. | A second trail style for pages that hang directly off the home page is a design decision for the framework, and one tester's passing remark is thin grounds for it. |
| — | The framework's `package.json` has no `files` list, so packing it for the starter also packs its tests, its documentation site and this example: 124 files, 2.3 MB. Adding it by folder (`bun add file:…`) failed on Windows with `EPERM` while copying; adding the packed file worked. | What the notebook consumer needs from the package is not something this example can tell me, and trimming a package another project installs is a release decision. The starter instructions use the packed file. |
| — | The documentation site still has eighteen pages in one flat menu. | `nav.parent` would fix it, but restructuring the docs is a content decision, separate from this example. |

## Both kinds of site were exercised

The changes touch the shared build, routing, layout and metadata, so both paths were run after them:

- Site mode: the framework's documentation site, and the café.
- Notebook mode: a scratch copy of the existing notebook consumer, built against the changed framework. Nothing was written to the consumer's own folders.

The results are in the [evidence report](EVIDENCE.md).
