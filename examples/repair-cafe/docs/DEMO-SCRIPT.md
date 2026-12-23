# Two-minute demo

The point to land: **one set of pages serves everyone.** A sighted visitor with a mouse, someone using only a keyboard, a screen reader user, a browser with JavaScript off and an AI agent all use the same links and the same form. The build refuses to ship a page that breaks that.

## Set up (before you start talking)

From `examples/repair-cafe`:

```powershell
bun run reset
```

```powershell
bun run start
```

Open `http://127.0.0.1:4178/` in a browser. Keep a terminal visible beside it.

## The script

Times are where you should be when you start each part.

**0:00. The home page.** ([screenshot](screenshots/01-home.png))

> “This is a repair café’s website. It’s fictional, and it’s built with One Front Door. The first thing on it is the answer to the first question: the next session, the time, the room and the address, and how many slots are left.”

**0:15. Can they fix a lamp?** Click **What we fix**, then **Lamps and lighting**. ([screenshot](screenshots/02-lamps.png))

> “I’ve got a broken table lamp. This page says they take it and what to bring. It’s also a page you can land on cold from a search: the breadcrumb and the menu say where you are.”

**0:30. Book, without touching the mouse.** Press `Tab` until **Book a slot on Saturday 16 January** has focus, and press `Enter`. `Tab` to the times, arrow to **11:00am**, `Tab` through the rest. Type `Table lamp flickers`, `Sam Tester`, `sam@visitor.example`. Press `Enter` on **Book this slot**. ([screenshot](screenshots/03-book-form-focus.png))

> “It says it’s a demonstration before I send anything. ‘Lamp or light’ is already chosen, because I came from the lamp page. It’s an ordinary form: there is no JavaScript on this site at all.”

**0:55. The confirmation.** ([screenshot](screenshots/04-confirmation.png))

> “What I booked, when to arrive, which room, what to bring, and what to do if I can’t come. The address of this page is the booking, so it survives a refresh.” Press `F5` to show it.

**1:10. A full session.** In the terminal:

```powershell
bun run reset full
```

Go back to the home page and refresh. ([screenshot](screenshots/05-home-session-full.png))

> “Now every slot on the 16th has gone. The page doesn’t leave you at a dead end. It says you can still walk in, names the next date with slots, and the button now books that date.”

Click **Book a slot on Saturday 6 February instead**. ([screenshot](screenshots/06-form-session-full.png))

**1:30. Someone beats you to it.** ([screenshot](screenshots/07-slot-taken.png), then [the recovery](screenshots/08-recovered-confirmation.png))

> “If someone takes your slot while you’re typing, you keep everything you typed, you’re told nothing was booked, and the first link takes you to a time that’s still free.”

You don’t need to reproduce this live. Show the screenshot, or run `bun run check:browser` beforehand and point at journey C2 in [`evidence/browser-checks.md`](evidence/browser-checks.md).

**1:40. The same door for a machine.** In the terminal:

```powershell
bun run check
```

> “The build also wrote `llms.txt`, a sitemap and structured data. This check reads them back and confirms they give the same date, time and address as the pages. They’re all generated from one file, `data/seed.json`.”

**1:50. The gate.** In the terminal:

```powershell
bun run audit
```

> “Every page passes eleven habitability checks or the build fails. If I add a form field with no label, the build stops and names the page and the field. That’s tested too.”

**2:00. Close.**

> “Fresh AI testers were given only a task and the home page address. They booked a slot, recovered from a full session, and found a booking again, using the same links and form you just watched. What they got stuck on is in the evidence report, with what was changed because of it.”

## Afterwards

```powershell
bun run reset
```

## If you have five more minutes

- Turn JavaScript off in the browser’s developer tools and repeat the booking. Nothing changes.
- Open `dist/llms.txt` and `dist/habitability.json`.
- Run `bun run reset broken`, send the form, and see what the page says when the booking can’t be saved ([screenshot](screenshots/10-could-not-save.png)).
- Show the phone layout ([home](screenshots/11-phone-home.png), [form](screenshots/12-phone-book.png), [confirmation](screenshots/14-phone-confirmation.png)).
- Switch your system to its dark scheme and reload ([home](screenshots/15-dark-home.png), [form](screenshots/16-dark-book.png), [confirmation](screenshots/17-dark-confirmation.png)).
