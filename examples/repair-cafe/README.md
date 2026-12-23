# Alderbank Repair Café

A complete site built with [One Front Door](../../README.md): a neighbourhood repair café where a visitor with a broken table lamp can find the next session, check that lamps are accepted, book a slot and get a confirmation.

Everything in it is fictional: the café, the hall, the people and their bookings.

The point of the example is that there is one way in. Someone using a mouse, someone using only a keyboard, someone listening to a screen reader, a browser with JavaScript switched off and a browser agent all use the same pages, the same links and the same form. The site ships no JavaScript at all.

## Run it

You need [Bun](https://bun.sh) 1.3 or later.

From the top of the repository:

```bash
bun install
```

Then, in this folder (`examples/repair-cafe`):

```bash
bun install
```

```bash
bun run start
```

Open <http://127.0.0.1:4178/>. `bun run start` builds the site into `dist/` and starts the booking desk in front of it. Stop it with Ctrl+C. To use another port: `bun run start --port 4300`.

## Reserve a slot

1. On the home page, follow **Check what we fix**, then **Lamps and lighting**, then **Book a slot on Saturday 16 January**.
2. Choose a time. “Lamp or light” is already chosen. Say what's wrong, give a made-up name and email address, and press **Book this slot**.
3. You land on a confirmation with its own address, such as `/booking/ARC-7K2M9P`. Refresh it, or close it and find it again from **Find your booking** with the reference.

The home page now shows one slot fewer.

## Reset the bookings

The bookings live in `data/bookings.json`, which is made from `data/seed.json` the first time the desk runs. Put them back at any time, including while the desk is running:

```bash
bun run reset
```

Two other starting points are there for trying what happens when things go wrong:

```bash
bun run reset full
```

```bash
bun run reset broken
```

`full` fills every slot at the next session, so the site has to send you somewhere else. `broken` makes the desk unable to save, so every booking attempt fails politely. `bun run reset` undoes both.

## Run the checks

```bash
bun test
```

Builds the site through the framework into a scratch folder and checks the result, then tests the booking rules and the desk over real HTTP.

```bash
bun run check
```

Reads the built `dist/` and checks that every internal link leads somewhere, and that `llms.txt`, `sitemap.xml`, the JSON-LD and the visible pages all give the same names, dates and place as `data/seed.json`.

```bash
bun run check:browser
```

Drives the site in the Chrome or Edge already on your computer (headless, with a throwaway profile): eight journeys with key presses only, then the same eight with JavaScript switched off, then axe-core in the light and dark schemes, a 320px reflow check and the accessibility tree. It takes about two minutes. It starts its own copy of the desk on a spare port, so it doesn't disturb one you have running. It rewrites `docs/evidence/` and `docs/screenshots/`.

```bash
bun run audit
```

Runs One Front Door's habitability audit over the pages in `dist/`. The same audit runs inside every build, and a page that fails it stops the build.

## The static site stands on its own

```bash
bun run build
```

`dist/` is plain files: the pages, `llms.txt`, `sitemap.xml`, `habitability.json` and the stylesheet. Any static host can serve it. Served that way, the booking form is shown switched off, with a note saying how to book instead, because there is no desk behind it to take the booking.

The booking desk (`server.js`) is part of this example, not part of the framework. It serves `dist/` and fills in the few parts of a page that depend on the bookings, using the same rooms the build used.

## What is where

```
repair-cafe/
├── ofd.config.js       Site name, address, and the data every page reads
├── data/seed.json      The café, the venue, the sessions and the starting bookings
├── src/pages/          The pages, in Markdown
├── src/rooms/          The session card, the booking form, the confirmation ticket
├── src/layouts/        The page shell
├── public/             Stylesheet, typefaces, pictures and icon
├── lib/cafe.js         The café's rules: dates, slots, validation, what a page shows
├── lib/store.js        The bookings file
├── lib/framework.js    The one import of One Front Door
├── server.js           The booking desk
├── scripts/            reset, check, check:browser
├── test/               bun test
└── docs/               Walkthrough, demo script, evidence, screenshots
```

## The design

The look is a repair bench: a dark workbench band cut with pinking shears, paper marked like a cutting mat, sessions as repair tags and a booking as a punched ticket. All of it is one stylesheet, [`public/style.css`](public/style.css). There is still no script on any page.

- **Typefaces** are served by the site itself from `public/fonts/`: Fraunces for headings, Figtree for text, Atkinson Hyperlegible Mono for the booking reference. Each is under the SIL Open Font Licence, and its licence sits next to it. Together they are about 100 kB.
- **Pictures** are five small SVG files in `public/img/`. Nothing is loaded from another site, which is what the desk's content security policy (`default-src 'self'`) requires.
- **Dark scheme.** The site follows the visitor's system setting. Both schemes go through the same contrast checks.
- **Motion** is decoration only: pages cross-fade, the lamp on the home page flickers on once, the ticket prints out, and a stitch sews across the top as you scroll. A browser without these features shows the page still. A visitor who has asked for less motion gets none.
- **One rule the stylesheet keeps:** nothing that holds text has a background image, and no decoration is laid over text. That keeps every colour pair measurable, so the automated contrast check can't be fooled by a texture.

## More

- [Change the venue, add a session](docs/AUTHORING.md): a short walkthrough for whoever looks after the site.
- [Two-minute demo script](docs/DEMO-SCRIPT.md), with [screenshots](docs/screenshots/).
- [Evidence report](docs/EVIDENCE.md): what was tested, how, and what is still unverified. Behind it: the [browser checks](docs/evidence/browser-checks.md) and the [agent runs](docs/evidence/agent-runs.md).
- [Friction record](docs/FRICTION.md): what building this site asked of the framework, and what changed.
- [Screen reader script](docs/SCREEN-READER-SCRIPT.md): a ten-minute manual check to run with NVDA, Narrator or VoiceOver.

## Use it as a starter

Copy this folder somewhere of your own (you can leave `docs/` behind), then:

1. Add the framework as a dependency of the copy. Until it is published to a registry, pack it from a checkout and add the file. In the framework’s folder:

   ```bash
   bun pm pack
   ```

   Then, in your copy, with the path to the file that made:

   ```bash
   bun add ../one-front-door/one-front-door-0.1.0.tgz
   ```

2. In `package.json`, change `bun ../../bin/ofd.js` to `ofd` in the four scripts that use it.
3. Make `lib/framework.js` one line: `export * from 'one-front-door';`

`bun run build`, `bun run start`, `bun test`, `bun run check` and `bun run audit` then work as they do here.

Then change `data/seed.json`, `ofd.config.js` and the pages to be about your own place. [Looking after the site](docs/AUTHORING.md) shows where each fact lives.
