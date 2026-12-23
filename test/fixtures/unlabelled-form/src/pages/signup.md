---
purpose: "Sign up for the newsletter."
position: "Root > Sign up"
heading: "Sign up"
nav:
  label: "Sign up"
  order: 2
---

<img src="/envelope.png">

<form action="/signup" method="post">
<input type="email" name="email" placeholder="you@example.org">
<select name="frequency"><option>Weekly</option><option>Monthly</option></select>
<button type="submit"></button>
</form>
