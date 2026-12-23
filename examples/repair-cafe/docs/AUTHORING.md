# Looking after the site

Two jobs come up again and again: the café moves, or a new date is confirmed. Both are a change to one file, `data/seed.json`. The pages, the footer, `llms.txt`, the sitemap and the structured data all read from it, so they cannot disagree.

Run every command from `examples/repair-cafe`.

## Change the venue

1. Open `data/seed.json` and change the `venue` block:

   ```json
   "venue": {
     "name": "Millrace Library",
     "room": "the Reading Room",
     "street": "2 Sluice Street",
     "town": "Alderbank"
   }
   ```

   `room` is written the way it reads in the middle of a sentence: “the Reading Room”.

2. Rewrite the directions by hand. They are in `src/pages/visit.md`, under “Where”, “Getting here” and “Access”. Nothing can generate the bus routes or the number of parking spaces for you.

3. Search the pages for the old place, in case it is named in passing:

   ```powershell
   Select-String -Path src\pages\*.md, src\pages\*\*.md -Pattern "Garden Room", "Weir Lane", "Community Hall"
   ```

   Each line it prints is a sentence somebody typed. With the site as it ships, that is the two lines of directions in `visit.md`, plus a sentence in `cannot-accept.md` about community halls in general. A line that also contains `::data[` is already reading the seed there.

4. Build, then check:

   ```powershell
   bun run build
   ```

   ```powershell
   bun run check
   ```

   The build stops if a page fails the habitability audit. The check reads the built site and fails if a page, `llms.txt`, the sitemap or the structured data gives a name, date or address that is not the seed’s.

## Add a session

1. In `data/seed.json`, add an entry to `sessions`. Keep them in date order.

   ```json
   {
     "id": "2027-02-20",
     "doors": "09:45",
     "start": "10:00",
     "end": "13:00",
     "utcOffset": "+00:00",
     "slots": ["10:00", "10:30", "11:00", "11:30", "12:00", "12:30"]
   }
   ```

   | Field | What it is |
   | --- | --- |
   | `id` | The date, as `YYYY-MM-DD`. It is also the session’s address on the booking page. |
   | `doors` | When the hall opens. Optional: without it, pages give the start time. |
   | `start`, `end` | Session times, 24-hour. |
   | `utcOffset` | `+00:00` in winter, `+01:00` in British Summer Time. It goes into the structured data so a calendar puts the event at the right hour. |
   | `slots` | The start of each bookable half hour. |

2. Build and check, as above.

3. Tell a running desk about it. The desk reads the seed when it starts, so stop it with Ctrl+C and start it again:

   ```powershell
   bun run start
   ```

   Existing bookings are kept. `bun run reset` is only for going back to the starting bookings.

The first session in the list with a date is “the next session” everywhere on the site. When a date has passed, delete its entry and its bookings, then build.

## Check what was generated

After a build, these files in `dist/` are what a search engine, a calendar or an AI agent reads. Open each one and look for the thing you changed.

| File | Look for |
| --- | --- |
| `dist/sessions/index.html` | A card for each date, with the room and address. |
| `dist/llms.txt` | The café’s description with the next date and the hall’s name, and every page listed under its section. |
| `dist/sitemap.xml` | One `<loc>` for each page: twelve of them. The thirteenth page, `404.html`, is left out on purpose. |
| `dist/index.html` | Near the top, a `<script type="application/ld+json">` block. The home page’s holds the next session as an `Event` with `startDate`, `endDate` and the `location`. `dist/sessions/index.html` holds every session. |
| `dist/habitability.json` | Every page with its score and the eleven checks. `summary.passed` equals `summary.total`. |

To see them without opening files:

```powershell
Select-String -Path dist\index.html, dist\sessions\index.html, dist\llms.txt -Pattern "Millrace Library", "2027-02-20" | Select-Object -First 12
```

`bun run check` makes the same comparison for every page, and `bun test` runs it against a fresh build. Both read the venue from the seed, so they keep passing after a move.

`bun run check:browser` is different: its journeys book particular times on 16 January and 6 February. It still passes after a venue change or an added date. If you remove or renumber those two dates, change the journeys in `scripts/browser-checks.js` to match.

## What is not in the seed

Some facts are sentences in a page, because they are explanations and not data:

- “First and third Saturday of the month”, and the note about any date you skip: `src/pages/sessions/index.md`.
- “Repairs start at 10am” and the 12:15pm cut-off for walk-in tickets: `src/pages/sessions/index.md` and `src/pages/sessions/without-booking.md`.
- What to bring for each kind of item: the pages in `src/pages/what-we-fix/`, and the one-line versions in `lib/cafe.js` (`ITEM_TYPES`) that the confirmation uses.

If you change session times, read those pages again.

## If the build stops

The message names the page, the check and the elements. For example:

```
✗ Habitability audit failed for …\src\pages\signup.md
  ✗ form-labels: 3 form control(s) with no label: <input name="email">, <select name="frequency">, <button type="submit"> — give each field a <label for="its-id">, and each button some text.

Build blocked. Fix habitability errors. Nothing was written.
```

(That one is from the framework’s deliberately broken test site, `test/fixtures/unlabelled-form`.)

Fix the elements it names and build again. Nothing is written to `dist/` until every page passes.
