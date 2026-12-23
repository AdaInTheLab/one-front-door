# Evidence report

What was run, where, what passed, what changed because of testing, and what is still unverified. Written on 23 December 2026.

## In short

- The four journeys pass by keyboard alone, with JavaScript switched off, and when a browser agent is given only the task and an address.
- No real screen reader was used. The accessibility tree was inspected instead, and there is a [manual script](SCREEN-READER-SCRIPT.md) for you to run.
- Everything was run again from a fresh clone of the branch, including a booking made by following the README.
- Nothing was pushed, published or deployed.

## Where it was run

| | |
| --- | --- |
| System | Windows 11 Pro, 10.0.26300 |
| Runtime | Bun 1.3.14 |
| Browser, scripted checks | Chrome 159.0.8154.113, headless, with a throwaway profile, driven over the DevTools protocol |
| Browser, agent runs | The Claude desktop app’s built-in browser pane |
| Automated accessibility | axe-core 4.14.1 |
| Screen reader | None |
| Agent testers | Claude Sonnet subagents, a new one for each run |

## Commands and results

From the top of the repository:

| Command | Result |
| --- | --- |
| `bun test` | 215 pass, 0 fail: 172 framework tests and this example’s 43 |
| `bun run build` (the documentation site) | Every page passes. Six link warnings, all there before this work: see below |

From `examples/repair-cafe`:

| Command | Result |
| --- | --- |
| `bun run build` | 13 pages, “All pages are habitable” |
| `bun test` | 43 pass, 0 fail |
| `bun run check` | 13 pages, 226 internal links, 2 sessions: links lead somewhere, and `llms.txt`, `sitemap.xml`, the JSON-LD and the pages agree with the seed |
| `bun run check:browser` | 16 of 16 journeys, 0 axe violations across 20 pages and states in light, phone and dark runs, 0 layout problems. About two minutes |
| `bun run audit` | 13 pages, all habitable |
| `bun run dev` | The static build served on its own, without the desk: pages answer, the form is shown switched off with a note saying how to book instead, and an unknown address gets the not-found page |
| `bun run start`, then a booking in a browser | Confirmation shown; see “From a fresh clone” |
| `bun run reset`, `reset full`, `reset broken` | Each did what the README says, with the desk running |

## The journeys

| Journey | Keyboard only | Keyboard, JavaScript off | Browser agent |
| --- | --- | --- | --- |
| A. From the home page: find the session, check lamps are accepted, book a slot | Passed | Passed | Passed, rounds 1 and 2 |
| B. From a deep link: work out where you are, find what to bring, reach the form | Passed | Passed | Passed, rounds 1 and 3 |
| C1. The next session is full | Passed | Passed | Passed, rounds 1, 2 and 3 |
| C2. The slot is taken while the form is being filled in | Passed | Passed | Passed, rounds 1, 2 and 3 |
| C3. The last slots on that date go while the form is being filled in | Passed | Passed | Covered by the agents’ C2 runs, where both slots went |
| D. Reopen a confirmation: date, place, next step | Passed | Passed | Passed, rounds 1 and 3 |
| E. An answer the desk can’t accept | Passed | Passed | Not run |
| F. The booking can’t be saved | Passed | Passed | Not run |

**Keyboard only** means real key events sent to Chrome: Tab, Shift+Tab, Enter, Space, arrow keys and typing. Nothing was clicked, and no script moved focus or submitted a form. Each step also checks that the focused control shows a focus ring. The steps, with the number of key presses, are in [`evidence/browser-checks.md`](evidence/browser-checks.md).

**JavaScript off** means Chrome’s own switch (`Emulation.setScriptExecutionDisabled`), and then the same journeys. The site ships no script, and the desk serves every page with a policy that forbids any (`script-src 'none'`), so the two columns are the same journey twice. That is the point.

**Browser agent** runs are in [`evidence/agent-runs.md`](evidence/agent-runs.md): twelve runs in three rounds, each by a tester given a task and an address and nothing else. All twelve ended with the right answer or confirmation.

## Accessibility

- **axe-core:** 0 violations at 1280×900 and at 390×844 in the light scheme, and at 1280×900 in the dark scheme, on every page and on the states a visitor can reach: session full, answers refused, slot taken, could not save, booking not found, page not found. Twenty in all, sixty runs. axe also reported nothing as “needs review”, so no text was left unmeasured behind a texture or a picture.
- **Reflow:** no page scrolls sideways at 320px wide.
- **Target size:** every link and control is at least 24 by 24 CSS pixels, or has that much room.
- **Accessibility tree:** saved for the home page, the lamp page, the confirmation, and the form in four states (as it opens, answers refused, session full, slot taken), in `evidence/ax-*.txt`. They show the landmarks, the heading order, the grouped times with their legend, “booked” as part of a disabled time’s name, and each problem linked to its field.
- **The framework’s gate:** eleven checks on every page, in every build. `test/gate.test.js` at the top of the repository builds a deliberately broken site and holds that the build fails, writes nothing, and names the page and each element.

The trees are what a screen reader is given. They are not a recording of what one says.

## What was fixed after testing

The full list, with what each tester met and what was seen in the next round, is the table in [`evidence/agent-runs.md`](evidence/agent-runs.md). The ones that mattered most:

1. **The room and the arrival time appeared only after booking.** Now on every session card and on the form.
2. **Nothing on a deep page said what the café is.** A line under the site name on every page.
3. **The preselected item could not be read without a screenshot.** The form now says it in words.
4. **A date that was full was still being offered** on the walk-in page, the three item pages and in the footer. Those pages now show the live session card, and the footer no longer offers booking.
5. **When the last slots went, the error named one slot and “choose another time” jumped to another date.** The box now says the date has no bookable slots left, and its links name where they go: “Choose a time on Saturday 6 February instead”, then the walk-in page.
6. **After that jump, the date heading had scrolled out of view.**
7. **There was no route from the home page to an existing booking.** Round 1 took a guess and two links. Round 3 took one link.
8. **The example booking reference was a real booking in the starting data.**
9. **The door time contradicted itself across two pages.** I introduced that while fixing round 1, and a round 2 tester caught it. All pages now read it from the seed.

Found by the scripted checks and by reading built output, before any tester:

- A slot’s label was announced twice and hid its “booked” text (framework fix F9).
- The published audit report carried full paths from the build machine (F10). The first fix wrote `../../../…` for a notebook’s entries kept in another repository; the notebook build showed that, and it was fixed again with a test.
- The site could not be tested while it was being served (F11).

Found while verifying from a fresh clone:

- Three tests and three browser checks spelled out the venue. They now read it from the seed, so the tests still pass after the venue is changed.
- Four sentences named the room or the hall by hand. They now read the seed. The only hand-typed venue text left is the directions.
- One focus check looked before the browser had applied `autofocus` and failed once on a busy machine. It now waits for focus to settle. It does not move focus.
- The walkthrough’s sitemap count was wrong (twelve addresses, not thirteen).

The framework changes are in the [friction record](FRICTION.md).

## From a fresh clone

This was done before the redesign, so its counts are the earlier ones (212 and 40 tests). The redesign has not been through a fresh clone.

The branch was cloned into an empty folder, where Git checks files out with Windows line endings. Then, in order:

1. `bun install` at the top and in `examples/repair-cafe`.
2. `bun test` at the top: 212 pass. `bun run build` at the top: the documentation site builds.
3. In the example: `bun run build`, `bun test`, `bun run check`, `bun run audit`, `bun run check:browser`. All passed, with the same counts as above.
4. `bun run start`, then the README’s steps in a browser: home page, “Check what we fix”, “Lamps and lighting”, “Book a slot on Saturday 16 January”, 11:00am, a made-up name and address, “Book this slot”. The confirmation gave the date, the time to arrive, the room and address, what to bring and what to do if you can’t come. The home page then showed one slot left. Reloading the confirmation showed the same booking.
5. `bun run reset` while the desk ran: two slots left again, and the test booking’s address answered “not found”. `bun run reset full`: “All bookable slots are taken”, with “Book a slot on Saturday 6 February instead”. `bun run reset broken`: a booking attempt answered 503 with “We couldn’t save your booking”. `bun run reset`: back to the start.
6. **The author walkthrough**, for real: the venue changed to a made-up library and a session added on 20 February. Build passed, `bun run check` passed with three sessions, `bun test` passed, `bun run check:browser` passed 16 of 16. The new hall was in the pages, `llms.txt` and the JSON-LD `location`; the new date was in the sessions page and its JSON-LD with the right start and end; the old room name was gone from every built page.
7. **The starter**: the example copied to a folder outside the repository, the framework added from a packed file, the scripts changed to `ofd`, and `lib/framework.js` made one line. `bun run build`, `bun test` (40 pass), `bun run check` and `bun run audit` passed, and the desk started and served the form.

## Both kinds of site

The framework changes touch the shared build, so both paths were run after the last of them.

- **Site mode:** the documentation site (every page passes) and this example.
- **Notebook mode:** a scratch copy of the existing notebook consumer’s configuration, pointed read-only at its real content: 108 pages and listings, every one passing. Its built pages were compared with a build from before the final framework change: only the build timestamp and the audit report’s `file` paths differed. Nothing was written to the consumer’s folders.

## Before this work

At the commit this branch starts from, the test suite passed and the documentation site built with every page passing. Six internal links on that site led nowhere, and nothing reported them. The build now lists them each time:

- `/favicon.png`, `/favicon-32.png`, `/apple-touch-icon.png`: asked for by the documentation layout, not in `public/`.
- `/research/literacy-gap`, `/research/sovereignty-and-relationship`, `/research/book-of-loaf`: linked from the documentation home page.

They are warnings and do not stop the build. I left them.

## Still unverified

- **No real screen reader.** Not NVDA, not Narrator, not VoiceOver. What exists is the accessibility tree and a script to follow.
- **No people.** Every tester was a language model. They find wording problems well and get lost less than a hurried person would.
- **Round 3’s fixes were not put in front of a new tester.** They are wording changes, checked by the automated suites and by reading the built pages.
- **One browser engine.** Chrome and the app’s browser pane. Not Firefox, not Safari.
- **No real phone.** The phone layout was checked at an emulated 390×844 and for reflow at 320px. At 390×844 the home page’s next-session card, with its booking and walk-in links, ends inside the first screen. A phone’s own toolbars leave less height than that: at 375×667 those two links still start below the first screen, and the “Book a slot” link in the menu is the one in view.
- **The redesign came after the agent runs.** The twelve tester runs used the first, plainer design. The redesign changed the stylesheet and added three wrapper elements to the page shell; the words, links, headings and form controls are the same, and the keyboard journeys, axe and the accessibility-tree outlines were all run again on the new design. No agent tester has used it.
- **Motion was only watched in Chrome.** The cross-page fade, the lamp, the ticket and the scroll-sewn stitch use features Firefox and Safari may not have. The stylesheet treats them as extras, but that fallback was not looked at in either browser. The reduced-motion, high-contrast (forced colours) and print styles are written and were not tested.
- **The dark scheme** was checked by axe at desktop width and looked at on three pages. At phone width only the home page was looked at, and axe did not run there.
- **One operating system.** Windows only, apart from the repository’s CI, which runs `bun test` on Linux and passes there. The browser checks have only run on Windows.
- **The fresh clone was on the same machine,** with Bun’s download cache already warm. A first install elsewhere needs the network for a handful of small packages.
- **The starter was installed from a packed file.** The framework is not on a registry, and installing it by folder failed on Windows.
- **Journeys E and F** (refused answers, failed save) were not given to agent testers.
- **The desk is a demonstration.** It keeps bookings in one JSON file, has no sign-in, and lets anyone with a reference open that booking. It is not something to put on the internet as it is.
- **No recording.** There are seventeen screenshots in [`screenshots/`](screenshots/), taken by the scripted run, and a [two-minute script](DEMO-SCRIPT.md).
