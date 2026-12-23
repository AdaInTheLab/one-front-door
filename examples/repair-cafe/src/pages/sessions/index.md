---
purpose: "Dates, times and how many bookable slots are left at each repair session."
position: "Front door > Sessions"
heading: "Sessions"
description: "Upcoming Alderbank Repair Café sessions at ::data[venue.name]. Next: ::data[next.dateLong], ::data[next.time]."
nav:
  label: "Sessions"
  order: 10
schema: CollectionPage
jsonld:
  mainEntity: "::data[jsonld.events]"
---

We meet on the first and third Saturday of the month in ::data[venue.room] at ::data[venue.name], ::data[venue.street], ::data[venue.town]. The hall doors open at ::data[next.doorsOpen], repairs start at 10am, and the last repair starts at 12:30pm.

There is no session on Saturday 2 January: the hall is closed over the new year.

## Upcoming sessions {#upcoming}

<!--live:sessions-->
::room[session-card]{each="sessions" class="session-card"}
<!--/live:sessions-->

## Two ways to come {#two-ways}

**With a booking.** Six repairs at each session can be booked ahead. A booking gives you a fixed 30-minute slot with a fixer, so you are not waiting around. [Book a repair slot](/book).

**Without a booking.** The other tables are kept for walk-ins, first come, first served. You take a numbered ticket at the welcome table, and tickets are given out until 12:15pm. [How coming without a booking works](/sessions/without-booking).

## If the date you want is full {#full}

When a session shows “All bookable slots are taken”, you still have three choices:

- Book the following session instead. Each date above shows how many slots are left.
- [Come without a booking](/sessions/without-booking). Arrive close to 10am for an early ticket: we stop giving them out at 12:15pm.
- If it can’t wait, email [::data[cafe.email]](mailto:::data[cafe.email]). Sometimes a booked slot is handed back, and we keep a short list of people to offer it to.

## What a session is like {#on-the-day}

Tell the volunteer at the welcome table your name and what you have brought. They will point you to the right bench: electrics by the window, sewing by the stage. You sit with the fixer while they work, and they will explain what they find. There is tea, coffee and usually cake.

Everything with a mains plug is safety tested before it goes home. If we can’t make something safe, we will tell you why, and we will not hand it back plugged in.
