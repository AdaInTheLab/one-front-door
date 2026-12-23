# Screen reader script

**No screen reader was used to test this site.** No one listened to it. What was checked instead is the accessibility tree: the names, roles and states the browser hands to a screen reader. Those are recorded in [`evidence/`](evidence/) as `ax-*.txt`, and they are evidence of what a screen reader is *given*, not of what one *says*.

This script is for you to run by ear. It takes about ten minutes. Each step says what to do and what you should hear. Exact wording differs between screen readers, so listen for the content, not the phrasing.

## Before you start

```powershell
bun run reset
```

```powershell
bun run start
```

Open `http://127.0.0.1:4178/` and start your screen reader.

| Screen reader | Start it | Next heading | Next form field | List headings | List landmarks |
|---|---|---|---|---|---|
| NVDA (Windows) | `Ctrl+Alt+N` | `H` | `F` | `Insert+F7` | `Insert+F7`, then Landmarks |
| Narrator (Windows) | `Win+Ctrl+Enter` | `H` | `F` | `Caps Lock+F6` | `Caps Lock+F5` |
| VoiceOver (macOS) | `Cmd+F5` | `VO+Cmd+H` | `VO+Cmd+J` | `VO+U` | `VO+U` |

Write down the screen reader, its version and the browser. Note anything that is missing, said twice, or said in the wrong order.

## 1. The home page

1. Load the page. **Hear:** the title “Alderbank Repair Café”.
2. Press `Tab` once. **Hear:** “Skip to main content, link”. Press `Enter`.
3. Read on from there. **Hear:** heading level 1 “Bring it broken. Mend it with us.”, then that the café is free and volunteer-run, with the date, the time and the hall.
4. Go to the next heading twice. **Hear:** “Next session”, heading level 2, then “Saturday 16 January 2027”, heading level 3.
5. Read the card. **Hear, as separate lines:** “10am to 1pm”; “The Garden Room, Alderbank Community Hall, 14 Weir Lane, Alderbank”; “2 of 6 bookable slots left”.
6. List the landmarks. **Hear:** banner, navigation “Main”, main, content information, and inside it “Next session” and “Contact”.
7. List the links. **Check:** every link makes sense on its own. There is no “click here” or “read more”.

## 2. Is a table lamp accepted?

1. In the Main navigation, open “What we fix”. Then open “Lamps and lighting”.
2. **Hear on arrival:** the title “Lamps and lighting — Alderbank Repair Café”.
3. Find the navigation called “Breadcrumb”. **Hear:** Home, What we fix, Lamps and lighting. The last one is the current page and is not a link.
4. In the Main navigation, “What we fix” should be announced as current.
5. Go by heading to “What to bring”. **Hear:** a list of five things, starting with the lamp itself with its plug still on.

## 3. Book a slot

1. Go to the heading “Bring yours in” and follow “Book a slot on Saturday 16 January”.
2. **Hear near the top:** a region called “About this booking form” that says this is a demonstration and the café is fictional.
3. Move to the first form field. **Hear:** a group called “1. Choose a time”, with the hint that each slot is 30 minutes and to arrive 10 minutes before it. Inside it, a group called “Saturday 16 January 2027, 10am to 1pm”.
4. Arrow through the times. **Hear:** “11:00am, radio button” and “12:30pm, radio button”. Times that have gone are announced as “booked” and unavailable (some screen readers skip them with the arrow keys). **Check:** no radio button is announced as “invalid” before you have sent anything.
5. Choose 11:00am.
6. Move on to “Kind of item”. **Hear:** “Lamp or light” already selected, and the sentence “‘Lamp or light’ is already chosen for you. Change it if that isn’t right.”
7. Move on. **Hear:** “What’s wrong with it?”, edit, required, with the hint about a few words being plenty. Type `Table lamp flickers, then goes off`.
8. **Hear:** “Your name”, edit, required. Type `Sam Tester`.
9. **Hear:** “Email address”, edit, required, with the hint that no email is sent in this demonstration. Type `sam@visitor.example`.
10. Move to the button. **Hear:** “Book this slot, button”, with the description that this is a demonstration booking. Press `Enter`.

## 4. The confirmation

1. **Hear on arrival:** the title, which starts “Booking ARC-” with your own reference and goes on “: Saturday 16 January 2027 at 11:00am — Alderbank Repair Café”. This is an ordinary page load, so focus starts at the top of the page: nothing moves it. Go to the next heading twice. **Hear:** “Your booking”, heading level 1, then “You’re booked: Saturday 16 January 2027 at 11:00am”, heading level 2.
2. Read on. **Hear, as term and definition pairs:** Booking reference; When, with “Please arrive by 10:50am”; Where, “The Garden Room, Alderbank Community Hall, 14 Weir Lane, Alderbank”; Bringing; Booked for.
3. Go to the heading “What happens next”. **Hear:** a list of five steps, ending with what to do if you can’t come.
4. Refresh the page. **Hear:** the same booking. Nothing is booked twice.

## 5. A problem with the form

1. Follow “Book a slot” in the Main navigation. Move straight to “Book this slot” and press `Enter` without filling anything in.
2. **Hear on arrival:** the title begins “Problem:”, and focus is on the heading “There is a problem with your booking”.
3. Press `Tab`. **Hear:** a link, “Choose a time”. Press `Enter`. **Hear:** focus land on the first time that is still free.
4. Go back to the list of problems. **Check:** there is one link for every question you left empty, and each one takes you to that question.
5. On the field “Your name”. **Hear:** “invalid entry” and the message “Problem: Enter your name”.

## 6. The slot has gone

This needs a second browser window, to be the other visitor.

1. Run `bun run reset`. In window one, open the booking form and choose 11:00am on 16 January. Fill in the rest. Don’t send it.
2. In window two, book 11:00am on 16 January with any made-up details.
3. In window one, press “Book this slot”.
4. **Hear on arrival:** the title “Problem: That slot has just been taken”, and focus on the heading with the same words. Then: someone else booked it, nothing has been booked for you yet, and what you entered is still here.
5. Press `Tab`. **Hear:** a link, “Choose another time on Saturday 16 January”. Press `Tab` again. **Hear:** a link, “Or come without a booking on Saturday 16 January”.
6. Follow the first link. **Hear:** focus land on “12:30pm, radio button”. Choose it, go to the button, and press `Enter`. **Hear:** the confirmation for 12:30pm.

## 7. The session is full

1. Run `bun run reset full` and load the home page again.
2. Read the “Next session” card. **Hear:** “All bookable slots are taken”, that you can still come on this date without a booking, and that the next date with bookable slots is Saturday 6 February.
3. **Hear two links:** “Book a slot on Saturday 6 February instead” and “Come without a booking on Saturday 16 January”.
4. Run `bun run reset` when you have finished.

## What the accessibility tree already shows

These are things read from the recorded trees, for comparison with what you hear.

- Every page has one banner, one navigation called “Main”, one main and one content information landmark. Deeper pages add a navigation called “Breadcrumb”.
- The booking form is a region called “Booking form”. Its times are radio buttons in a group named for the date. The three text fields are named by their labels and marked required.
- Booked times are radio buttons named, for example, “10:00am booked”, and marked disabled.
- No field is marked invalid until the desk has refused an answer. After that, each refused field is marked invalid and described by its message.
- The confirmation is an article with a description list of five terms.

One thing the tree cannot show is the order and pacing of speech, and whether the long hint on “1. Choose a time” is tiring to hear every time focus enters the group. That is the main thing to listen for.
