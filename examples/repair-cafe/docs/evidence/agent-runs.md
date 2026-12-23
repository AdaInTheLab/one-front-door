# Agent runs

Twelve runs by browser agents that had not seen the implementation, in three rounds on 23 December 2026. Each round found things, the site was changed, and the affected journeys were run again with new testers.

## How the runs were made

- **Tester:** a new Claude Sonnet subagent for every run, driving a browser pane (clicks, typing, page text, the accessibility tree, screenshots). No tester was reused, and none could read files, run commands or run scripts in the page.
- **What it was given:** a task in a visitor’s words and one address. Nothing about the site’s structure, its pages or its code.
- **Site:** this example, built and served by its booking desk on `127.0.0.1`, one desk per scenario with its own bookings file. Each desk logged every request; the paths below are from those logs.
- **Scenarios:** the starting bookings (two slots free on 16 January); `full` (16 January fully booked); and a rigged desk for the race, where another visitor books both remaining 16 January slots just after the form is first served.
- **What this is not:** a test with people. The testers are language models. They read quickly, do not get tired, and report wording problems more readily than a hurried person would. Their hesitations are useful; their success is weaker evidence than a person’s.

Tools the testers used sometimes lagged a page behind after a click, or listed radio buttons without their selected state. Those are marked “tool” below and were not treated as faults in the site.

## Results

Every run ended with the right answer.

| Round | Journey | Start | Outcome |
| --- | --- | --- | --- |
| 1 | A. Find the session, check lamps, book | `/` | Booked 16 January 11:00am, `ARC-V3PJJQ` |
| 1 | B. Deep link: where am I, what to bring, reach the form | `/what-we-fix/lamps` | Reached `/book?item=lamp` |
| 1 | C1. The next session is full | `/` | Booked 6 February 10:30am, `ARC-DPDB6P` |
| 1 | C2. The slot goes while you type | `/` | Told nothing was booked; booked 6 February 10:30am, `ARC-MC85GZ` |
| 1 | D. Reopen a booking from a handwritten note | `/` | Found `ARC-4T9KMW`: date, place, next step |
| 2 | A | `/` | Booked 16 January 11:00am, `ARC-NQ4XWX` |
| 2 | C1 | `/` | Chose to walk in on 16 January, with a complete plan |
| 2 | C2 | `/` | Booked 6 February 10:30am, `ARC-DGZ7VX` |
| 3 | B | `/what-we-fix/lamps` | Reached `/book?item=lamp#session-2027-01-16` |
| 3 | C1 | `/` | Chose to walk in on 16 January, with a complete plan |
| 3 | C2 | `/` | Booked 6 February 11:00am, `ARC-FHTV4Q` |
| 3 | D | `/` | Found `ARC-4T9KMW` in one link from the home page |

## What changed because of testing

| Found in | What the tester met | What changed | Seen in the next round |
| --- | --- | --- | --- |
| 1 A | “Arrive by 10:50am” and “the Garden Room” appeared only after booking. | The room is in every session card, the footer and the form; the form says “Please arrive 10 minutes before yours”. | 2 A knew both before pressing the button. |
| 1 A, 1 B | “Almost always a ten-minute job” beside a 30-minute slot. | “Often ten minutes, well inside a 30-minute slot”; the confirmation says many repairs take less. | Not raised again. |
| 1 A | “New sessions are added a month ahead”, with a date six weeks ahead already listed. | “New dates are listed as soon as the hall confirms them.” | Not raised again. |
| 1 B | Landing cold on the lamp page, nothing said what a repair café is. | A line under the site name on every page: “Free repairs with volunteer fixers”. | 3 B quoted it as the answer to “what is this place”. |
| 1 B | Page text did not show that “Lamp or light” was already chosen; it took a screenshot. | The form says it in words: “‘Lamp or light’ is already chosen for you. Change it if that isn’t right.” | 3 B: “Without a screenshot: yes, because of the ‘already chosen for you’ sentence.” |
| 1 B, 1 C1, 1 C2 | Three differently worded booking links on one page, and a footer “Book a repair slot” beside a date that was full. | The footer link is “Dates and booking”, and goes to the sessions page. | 3 B counted two direct links and chose without pausing. |
| 1 B | “Hand back a lamp we couldn’t make safe” took a second read. | Rewritten: what we won’t do is call it mended; it is labelled “do not use” and is still yours. | Not raised again. |
| 1 C1 | The walk-in page offered “Book a repair slot while there are some left” for a date that had none. | The walk-in page shows the live session card, with its status and the next date that can be booked. | 2 C1 quoted the status from that page. |
| 1 C2 | The error box named one slot when the whole day had gone, and “choose another time” jumped to another date. | The box says the date “now has no bookable slots left”, and the link names where it goes. | 2 C2 and 3 C2: whole-day status clear from the box. |
| 1 C2 | “Come without a booking” in the error box was plain text. | It is a link, second in the box. | 2 C2 and 3 C2 listed both ways forward as links. |
| 1 D | No route from the home page to an existing booking; the tester guessed “Book a slot” and found the link under the form. | “Already booked? Find your booking” on the home page, and “Find your booking” in every footer. | 3 D: one link from home, first try. |
| 1 D | The example reference in the hint was a real booking in the starting data. | The example is `ARC-AB12CD`, which the desk can never issue (it never uses the digit 1). A test holds that. | 3 D: the hint “helped a lot”. |
| 1 D | Nothing said that anyone with the address can open the booking, that the phone is only answered on session mornings, or how to change a time. | All three are on the confirmation. | 3 D quoted them. |
| 1 D | Asked to arrive at 9:50am for a session starting at 10am, with nothing to say the doors would be open. | A door time in the seed, shown on the confirmation. | 3 D: “The hall doors open at 9:45am.” |
| 2 C1 | **A contradiction I had introduced:** the walk-in page said doors open at 9:45am, the sessions page said 10am. | Both read the door time from the seed. | 3 C1: “These two agree.” |
| 2 C1 | “Tables kept for walk-ins” on one page, “the gaps between booked repairs” on another. | One account: walk-ins have their own tables, so a fully booked date still has walk-in repairs. | 3 C1: “They broadly agree.” |
| 2 C1 | The lamp page offered “Book a slot for your lamp” beside a full date: “the most misleading one”. | The three item pages show the live session card. When the date is full it says so and offers the next one. | 3 C1 listed it only as a general invitation to book. |
| 2 C2 | The recovery link was long, ended with the action and did not name the date. | “Choose a time on Saturday 6 February instead”. | 3 C2 used it without comment. |
| 2 C2 | After the jump, the date heading had scrolled out of view above the times. | The target keeps room above it, so the date heading stays in view. A keyboard journey checks it. | 3 C2: “I could tell which date the free times belonged to.” |
| 2 A | “We will email back” beside “no email is sent”; the confirmation’s bring list shorter than the lamp page’s. | “We will tell you before the day”; the confirmation lists plug, bulb, loose parts and shade. | 3 C2 quoted the fuller list. |
| 3 C1 | “First and third Saturday” but no 2 January. | The sessions page says there is no session on 2 January, and why. | Checked by reading the built page, not by a new tester. |
| 3 C1, 3 D | The door time was missing from “Find us”, where both looked for it. | It is there, from the seed. A test holds the three pages together. | As above. |
| 3 C1 | The 12:15pm cut-off for walk-in tickets was only on the walk-in page. | Also on the sessions page, twice. | As above. |
| 3 B | “Booking from here fills in…”: “here” was vague. | “The booking link in that box fills in ‘Lamp or light’ on the form for you.” | As above. |
| 3 B | Footer “nothing you enter is sent anywhere” beside the form’s “saved only on the computer running this site”. | Footer: “nothing you enter leaves the computer it is running on”. | As above. |
| 3 D | No help on the lookup page for a lost reference; the confirmation did not say to quote the reference. | Both added. | As above. |

The round 3 fixes are wording only. They were checked with the automated suites and by reading the built pages. No fourth round of testers was run.

## Noticed and left

- **No cancel or change control.** Raised in every round. Cancelling is by email or phone, and the confirmation says so. A cancel flow would need the desk to prove who is asking, which is more than a demonstration desk should pretend to do.
- **The footer names the next session but cannot say it is full.** It is the same static text on every page. It no longer offers booking, only “Dates and booking”.
- **The home page’s first paragraph names the date before the card says it is full.** The card is directly below.
- **The menu’s “Book a slot” gives no sign that the next date is full.** The form it leads to says so at once and offers the next date.
- **A link to a time puts focus on it but does not select it.** Selecting a time for someone is the wrong side of that line. The link says “Choose”.
- **How likely a walk-in is to be seen is not stated.** The café would not know.
- **The breadcrumb puts “Your booking” under “Book a slot”.** One tester paused on it.
- **After following the recovery link, a row of the earlier date’s booked times is still visible above the new date’s heading.**
- **One tool oddity in round 1** (a page read that listed no form controls after going back to the form) did not happen again and was not investigated.

## The runs

Paths are from the desks’ request logs. Quotations are what the tester reported reading on the page.

### Round 1

**A. Home page to a booked slot.** 23 tool calls, about 40 seconds.
`/` → `/what-we-fix` → `/what-we-fix/lamps` → `/book?item=lamp` → `POST /book` 303 → `/booking/ARC-V3PJJQ`
Used: “What we fix” (menu), “Lamps and lighting”, “Book a slot for your lamp”, the 11:00am time, “What’s wrong with it?”, “Your name”, “Email address”, “Book this slot”.
Hesitated on: the word “bookable” (took it, correctly, to mean walk-in places are separate).

**B. Deep link.** 5 tool calls, about 30 seconds.
`/what-we-fix/lamps` → `/book?item=lamp`. Nothing sent.
Placed the page from the breadcrumb “Home > What we fix > Lamps and lighting”, the marked menu item and the heading: “clear within a few seconds”.
Hesitated on: which of three booking links to take; what a repair café is.

**C1. The next session is full.** 30 tool calls, about 50 seconds.
`/` → `/book` → `/sessions/without-booking` → `/book` → `POST /book` 303 → `/booking/ARC-DPDB6P`
Tried the disabled “10:00am booked” time; it refused. Read: “All bookable slots are taken. You can still come on this date without a booking: the walk-in tables are first come, first served. The next date with bookable slots is Saturday 6 February.”
Hesitated on: whether 16 January still had slots, because the walk-in page implied it might.

**C2. The slot goes while the form is being filled in.** 8 tool calls, about 45 seconds.
`/` → `/book` → (another visitor books 11:00 and 12:30) → `POST /book` 409 → `POST /book` 303 → `/booking/ARC-MC85GZ`
Read: “That slot has just been taken” and “Nothing has been booked for you yet. Everything else you entered is still here.” Could tell nothing was booked: “Yes, clearly.”
Hesitated on: whether the whole day had gone; “choose another time” leading to another date.

**D. Reopen a booking.** 19 tool calls, about 40 seconds. The note read “arc 4t9kmw”.
`/` → `/book` → `/booking` → `/booking?ref=arc+4t9kmw` 303 → `/booking/ARC-4T9KMW` → `/visit` → back
Hesitated on: where to look from the home page; whether lower case with a space would be accepted (it was).

### Round 2

**A.** 24 tool calls, about 46 seconds.
`/` → `/what-we-fix` → `/what-we-fix/lamps` → `/book?item=lamp` → `POST /book` 303 → `/booking/ARC-NQ4XWX`
Before pressing the button, read: “Each slot is 30 minutes with a volunteer fixer. Please arrive 10 minutes before yours.”

**C1.** 30 tool calls, about 65 seconds. No booking made.
`/` → `/book` → `/sessions/without-booking` → `/what-we-fix` → `/what-we-fix/lamps` → `/book?item=lamp` → `/sessions` → `/visit` → `/sessions/without-booking`
Understood on the home page that the date was full. Plan: 16 January, “around 10am is best”, “by 12:15pm at the latest”, the room and address, name at the welcome table, what to bring.
Hesitated on: two different door times; the lamp page still inviting a booking.

**C2.** 26 tool calls, about 58 seconds.
`/` → `/book` → (rig) → `POST /book` 409 → `POST /book` 303 → `/booking/ARC-DGZ7VX`
Hesitated on: the date heading out of view after the jump; the link not selecting a time.

### Round 3

**B.** 7 tool calls, about 42 seconds.
`/what-we-fix/lamps` → `/about` → back → `/book?item=lamp`. Nothing sent.
Went to “Who we are” to learn who runs it. Found two direct booking links and took the one in the session card.

**C1.** 19 tool calls, about 90 seconds. No booking made. Asked to compare door times and walk-in wording across pages.
`/` → `/what-we-fix` → `/what-we-fix/lamps` → `/book` → `/sessions/without-booking` → `/sessions` → `/visit` → `/about` → `/booking` → `/what-we-fix` → `/what-we-fix/cannot-accept` → `/what-we-fix/small-electricals` → `/what-we-fix/clothes-and-textiles` → `/sessions/without-booking`
Plan: 16 January, 10am to 1pm, by 12:15pm at the latest, doors 9:45am, the Garden Room, numbered ticket, what to bring, what happens if time runs out.
Hesitated on: the missing 2 January.

**C2.** 27 tool calls, about 68 seconds.
`/` → `/book` → (rig) → `POST /book` 409 → `POST /book` 303 → `/booking/ARC-FHTV4Q`
Read: “Someone else booked it while you were filling in the form, and Saturday 16 January now has no bookable slots left. Nothing has been booked for you yet. Everything else you entered is still here.” Followed “Choose a time on Saturday 6 February instead”, chose 11:00am.
Hesitated on: whether to walk in or rebook; a leftover row of booked times at the top after the jump.

**D.** 8 tool calls, about 48 seconds.
`/` → `/booking` → `/booking?ref=arc+4t9kmw` 303 → `/booking/ARC-4T9KMW` → `/visit` → back
Read: “Saturday 16 January 2027 at 10:00am”; “The Garden Room, Alderbank Community Hall, 14 Weir Lane, Alderbank”; “by 9:50am”; “The hall doors open at 9:45am”.
Hesitated on: the breadcrumb; where the door time was.
