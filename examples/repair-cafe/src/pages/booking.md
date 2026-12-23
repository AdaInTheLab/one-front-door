---
purpose: "Check the time, place and details of a repair slot you have booked."
position: "Front door > Book a repair slot > Your booking"
heading: "Your booking"
nav:
  label: "Your booking"
  order: 51
  parent: /book
---

<!--live:booking-->
<!--/live:booking-->

<!--live:lookup-->
## Find a booking {#find}

A booking reference is ARC- and six more letters or numbers, like ::data[exampleRef]. Yours is on the page you saw when you booked. Capitals, spaces and the hyphen don’t matter.

Lost your reference? Email [::data[cafe.email]](mailto:::data[cafe.email]) with your name and the date you booked, and we will find it.

<form action="/booking" method="get" class="lookup-form">
<p class="field">
<label for="ref">Booking reference</label>
<input type="text" id="ref" name="ref" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="16" required>
</p>
<p class="form-action"><button type="submit" class="button">Find my booking</button></p>
</form>

## No booking yet? {#none}

[Book a repair slot](/book), or [come without a booking](/sessions/without-booking).
<!--/live:lookup-->
