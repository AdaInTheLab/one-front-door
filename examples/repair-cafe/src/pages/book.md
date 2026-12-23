---
purpose: "Reserve a free 30-minute repair slot with a volunteer fixer."
position: "Front door > Book a repair slot"
heading: "Book a repair slot"
description: "Book a free 30-minute repair slot at Alderbank Repair Café. Next session: ::data[next.dateLong], ::data[next.time], at ::data[venue.name]. A demonstration booking form."
nav:
  label: "Book a slot"
  order: 50
---

<aside class="demo-notice" aria-label="About this booking form">

**This is a demonstration.** Alderbank Repair Café is fictional. A booking made here reserves a made-up slot, saved only on the computer running this site. Nothing is sent to anyone, and you can use made-up details.

</aside>

Sessions are in ::data[venue.room] at ::data[venue.name], ::data[venue.street], ::data[venue.town]. Before you book, [check what we fix](/what-we-fix) and what to bring with it.

<!--live:form-errors-->
<!--/live:form-errors-->

<!--live:booking-form-->
::room[booking-form]{from="form" label="Booking form"}
<!--/live:booking-form-->

## If there is no time that suits {#no-time}

- [Come without a booking](/sessions/without-booking). The walk-in tables are first come, first served from 10am.
- Look at [all the dates](/sessions). New dates are listed as soon as the hall confirms them.
- If it can’t wait, email [::data[cafe.email]](mailto:::data[cafe.email]) and ask to be told if a slot is handed back.

## Already booked? {#already}

[Find your booking](/booking) with the reference we gave you.
