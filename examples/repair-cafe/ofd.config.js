/**
 * Alderbank Repair Café — site configuration.
 *
 * The café's facts (venue, sessions, who has booked what) live in
 * data/seed.json and are shaped by lib/cafe.js. Pages reach them through
 * `data`: ::data[next.dateLong] in prose, each="sessions" on a room.
 * To change the venue or add a session, edit data/seed.json — not here,
 * and not the pages. See docs/AUTHORING.md.
 */
import seed from './data/seed.json';
import { viewData } from './lib/cafe.js';

const siteUrl = 'https://alderbankrepair.example';
const data = viewData(seed, seed.bookings, { siteUrl });

export default {
  siteName: seed.cafe.name,
  siteDescription:
    'A free, volunteer-run repair café in Alderbank. Bring a broken lamp, toaster or coat and mend it with us. (A fictional café: this is a demonstration site.)',
  siteUrl,
  data,

  contact: [
    { label: 'Email', url: `mailto:${seed.cafe.email}` },
    { label: 'Phone', url: `tel:${seed.cafe.phone.replace(/\s+/g, '')}` },
  ],

  footer: `
    <section class="footer-next" aria-label="Next session">
      <p class="footer-kicker">Next session</p>
      <p><strong>${data.next.dateLong}</strong>, ${data.next.time}</p>
      <p>${data.venue.where}</p>
      <p><a href="/sessions">Dates and booking</a> · <a href="/sessions/without-booking">Come without a booking</a></p>
    </section>
    <section class="footer-contact" aria-label="Contact">
      <p class="footer-kicker">Get in touch</p>
      <p><a href="mailto:${seed.cafe.email}">${seed.cafe.email}</a></p>
      <p>${seed.cafe.phone}</p>
      <p><a href="/visit">How to find us</a> · <a href="/about">Who we are</a> · <a href="/booking">Find your booking</a></p>
    </section>
    <p class="footer-demo">Alderbank Repair Café is fictional. This is a demonstration site: nothing you enter leaves the computer it is running on.</p>`,
};
