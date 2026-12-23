/**
 * The booking desk, asked the way a browser asks: real requests, ordinary
 * form posts, no script. Each test starts from the seed.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { build } from '../lib/framework.js';
import seed from '../data/seed.json';
import { whereLine } from '../lib/cafe.js';
import { createDesk } from '../server.js';

const PROJECT = resolve(import.meta.dir, '..');
let scratch;
let desk;
let server;
let base;

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'cafe-desk-'));
  const dist = join(scratch, 'dist');
  await build({ projectRoot: PROJECT, outDir: dist, quiet: true });
  desk = createDesk({ dist, bookingsFile: join(scratch, 'bookings.json') });
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: desk.fetch });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
  rmSync(scratch, { recursive: true, force: true });
});

beforeEach(() => desk.store.reset('seed'));

const get = (path) => fetch(base + path, { redirect: 'manual' });

async function token() {
  const html = await (await get('/book')).text();
  return html.match(/name="token" value="([^"]+)"/)[1];
}

function post(fields) {
  return fetch(`${base}/book`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
}

const lamp = (extra = {}) => ({
  slot: '2027-01-16T11:00',
  itemType: 'lamp',
  details: 'Table lamp flickers, then goes off.',
  name: 'Sam Tester',
  email: 'sam@visitor.example',
  ...extra,
});

describe('reading the site through the desk', () => {
  test('pages are the built pages, with a form that is switched on', async () => {
    const res = await get('/book?item=lamp');
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("script-src 'none'");
    expect(html).not.toContain('Bookings are switched off');
    expect(html).toMatch(/<button type="submit"[^>]*aria-describedby="demo-note" >/);
    expect(html).toMatch(/id="item-lamp" value="lamp" checked>/);
    expect(html).toContain('<h1>Book a repair slot</h1>');
  });

  test('static files, the not-found page, and paths that try to climb out', async () => {
    expect((await get('/llms.txt')).status).toBe(200);
    expect((await get('/what-we-fix/lamps')).status).toBe(200);
    const missing = await get('/no-such-page');
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain('We can’t find that page');
    expect((await fetch(`${base}/%2e%2e/%2e%2e/package.json`)).status).toBe(404);
    expect((await fetch(`${base}/book`, { method: 'DELETE' })).status).toBe(405);
  });
});

describe('booking through the form', () => {
  test('a booking redirects to a confirmation that survives a refresh', async () => {
    const res = await post({ token: await token(), ...lamp() });
    expect(res.status).toBe(303);
    const where = res.headers.get('location');
    expect(where).toMatch(/^\/booking\/ARC-[A-Z0-9]{6}$/);

    for (let visit = 0; visit < 2; visit++) {
      const page = await get(where);
      const html = await page.text();
      expect(page.status).toBe(200);
      expect(html).toContain('You’re booked: Saturday 16 January 2027 at 11:00am');
      expect(html).toContain('Please arrive by 10:50am');
      expect(html).toContain(whereLine(seed));
      expect(html).toContain('What happens next');
      expect(html).toContain('href="/what-we-fix/lamps"');
      expect(html).toMatch(/<title>Booking ARC-[A-Z0-9]{6}: Saturday 16 January 2027 at 11:00am — Alderbank Repair Café<\/title>/);
    }
  });

  test('the booked slot is gone from every page that shows availability', async () => {
    await post({ token: await token(), ...lamp() });
    expect(await (await get('/')).text()).toContain('1 of 6 bookable slots left');
    expect(await (await get('/sessions')).text()).toContain('1 of 6 bookable slots left');
    expect(await (await get('/book')).text())
      .toMatch(/id="slot-2027-01-16-1100" value="2027-01-16T11:00" disabled>/);
  });

  test('pressing the button twice books once', async () => {
    const t = await token();
    const first = await post({ token: t, ...lamp() });
    const second = await post({ token: t, ...lamp() });
    expect(second.status).toBe(303);
    expect(second.headers.get('location')).toBe(first.headers.get('location'));
    expect(desk.store.read().bookings.length).toBe(6);
  });

  test('a slot taken by someone else: the page says so and offers what is left', async () => {
    const mine = await token();
    await post({ token: await token(), ...lamp({ name: 'Kit Other' }) });
    const res = await post({ token: mine, ...lamp() });
    const html = await res.text();
    expect(res.status).toBe(409);
    expect(html).toContain('<title>Problem: That slot has just been taken — Alderbank Repair Café</title>');
    expect(html).toContain('Nothing has been booked for you yet');
    expect(html).toContain('Still free: Saturday 16 January (12:30pm); Saturday 6 February');
    // Both ways forward are links, not just words.
    expect(html).toContain('<a href="#slot-2027-01-16-1230">Choose another time on Saturday 16 January</a>');
    expect(html).toContain('Problem: The 11:00am slot on Saturday 16 January has just been taken — choose another time');
    expect(html).toContain('<a href="/sessions/without-booking">Or come without a booking on Saturday 16 January');
    // What they typed is still there; the slot that went can't be chosen.
    expect(html).toContain('value="Sam Tester"');
    expect(html).toContain('>Table lamp flickers, then goes off.</textarea>');
    expect(html).toMatch(/id="item-lamp" value="lamp" checked>/);
    expect(html).toMatch(/id="slot-2027-01-16-1100" value="2027-01-16T11:00" disabled>/);

    // Recovering: the same form, another time, goes through.
    const again = await post({ token: mine, ...lamp({ slot: '2027-01-16T12:30' }) });
    expect(again.status).toBe(303);
  });

  test('when the slot that went was the last one that day, the page says the day is full', async () => {
    const mine = await token();
    // Two other people take both remaining 16 January slots.
    await post({ token: await token(), ...lamp({ name: 'Kit Other' }) });
    await post({ token: await token(), ...lamp({ name: 'Lou Other', slot: '2027-01-16T12:30' }) });
    const html = await (await post({ token: mine, ...lamp() })).text();
    expect(html).toContain('Saturday 16 January now has no bookable slots left');
    // The link says "another date", and goes to the next date that has one.
    expect(html).toContain('<a href="#slot-2027-02-06-1030">Choose a time on Saturday 6 February instead</a>');
    expect(html).toContain('<a href="/sessions/without-booking">Or come without a booking on Saturday 16 January');
    expect(html).toContain('Still free: Saturday 6 February (10:30am');
  });

  test('arriving from an item page says in words which item is chosen', async () => {
    const fromLamps = await (await get('/book?item=lamp')).text();
    expect(fromLamps).toContain('“Lamp or light” is already chosen for you. Change it if that isn’t right.');
    expect(fromLamps).toMatch(/id="item-lamp" value="lamp" checked>/);
    const plain = await (await get('/book')).text();
    expect(plain).not.toContain('is already chosen for you');
    const nonsense = await (await get('/book?item=piano')).text();
    expect(nonsense).not.toContain('is already chosen for you');
  });

  test('the walk-in page knows when the next date is full, and never links to itself', async () => {
    const open = await (await get('/sessions/without-booking')).text();
    expect(open).toContain('2 of 6 bookable slots left');
    expect(open).toContain('<a class="button" href="/book#session-2027-01-16">Book a slot on Saturday 16 January</a>');
    desk.store.reset('full');
    const full = await (await get('/sessions/without-booking')).text();
    expect(full).toContain('All bookable slots are taken');
    expect(full).toContain('The next date with bookable slots is Saturday 6 February');
    expect(full).toContain('<a class="button" href="/book#session-2027-02-06">Book a slot on Saturday 6 February instead</a>');
    const card = full.match(/<!--live:walk-in-next-->[\s\S]*?<!--\/live:walk-in-next-->/)[0];
    expect(card).not.toContain('href="/sessions/without-booking"');
  });

  test('a “what we fix” page offers the next date that can be booked, with its item filled in', async () => {
    const open = await (await get('/what-we-fix/lamps')).text();
    expect(open).toContain('<a class="button" href="/book?item=lamp#session-2027-01-16">Book a slot on Saturday 16 January</a>');
    desk.store.reset('full');
    const full = await (await get('/what-we-fix/lamps')).text();
    expect(full).toContain('All bookable slots are taken');
    expect(full).toContain('<a class="button" href="/book?item=lamp#session-2027-02-06">Book a slot on Saturday 6 February instead</a>');
    const toaster = await (await get('/what-we-fix/small-electricals')).text();
    expect(toaster).toContain('href="/book?item=small-electrical#session-2027-02-06"');
    const coat = await (await get('/what-we-fix/clothes-and-textiles')).text();
    expect(coat).toContain('href="/book?item=clothing#session-2027-02-06"');
  });

  test('a full session offers the next date and the walk-in tables', async () => {
    desk.store.reset('full');
    const home = await (await get('/')).text();
    expect(home).toContain('All bookable slots are taken');
    expect(home).toContain('<a class="button" href="/book#session-2027-02-06">Book a slot on Saturday 6 February instead</a>');
    expect(home).toContain('<a href="/sessions/without-booking">Come without a booking on Saturday 16 January</a>');
    const book = await (await get('/book')).text();
    expect(book).toContain('Every bookable slot on this date is taken');
  });

  test('missing and malformed answers come back as a list of what to fix', async () => {
    const res = await post({ token: await token(), name: 'Sam <b>Tester</b>', email: 'sam' });
    const html = await res.text();
    expect(res.status).toBe(422);
    expect(html).toContain('<title>Problem: There is a problem with your booking');
    expect(html).toContain('<h2 id="problem-title" tabindex="-1" autofocus>');
    expect(html).toContain('<a href="#email">Enter an email address in the usual form, like name@example.org</a>');
    expect(html).toContain('id="email-error">Problem: Enter an email address');
    expect(html).toMatch(/id="email"[^>]*value="sam"[^>]*aria-invalid="true"/);
    // What they typed comes back as text, never as markup.
    expect(html).toContain('value="Sam &lt;b&gt;Tester&lt;/b&gt;"');
    expect(html).not.toContain('<b>Tester</b>');
    expect(desk.store.read().bookings.length).toBe(5);
  });

  test('when the booking can’t be saved, the page says so and keeps the answers', async () => {
    desk.store.reset('broken');
    const res = await post({ token: await token(), ...lamp() });
    const html = await res.text();
    expect(res.status).toBe(503);
    expect(html).toContain('We couldn’t save your booking');
    expect(html).toContain('nothing has been booked');
    expect(html).toContain('01632 960 417');
    expect(html).toContain('value="Sam Tester"');
    expect(html).toMatch(/id="slot-2027-01-16-1100" value="2027-01-16T11:00" checked>/);
  });

  test('requests that are not the form are turned away', async () => {
    const json = await fetch(`${base}/book`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    expect(json.status).toBe(400);
    expect(await json.text()).toContain('We couldn’t read that booking');

    const elsewhere = await fetch(`${base}/book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'http://elsewhere.example' },
      body: 'name=x',
    });
    expect(elsewhere.status).toBe(403);
    expect(desk.store.read().bookings.length).toBe(5);
  });
});

describe('finding a booking again', () => {
  test('by reference, however it is typed', async () => {
    const res = await get('/booking?ref=arc%204t9kmw');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/booking/ARC-4T9KMW');
    const html = await (await get('/booking/ARC-4T9KMW')).text();
    expect(html).toContain('You’re booked: Saturday 16 January 2027 at 10:00am');
    expect(html).toContain('Booked for');
    // A confirmation isn't asked whether it has a booking yet.
    expect(html).not.toContain('No booking yet?');
    // The confirmation doesn't publish the email address.
    expect(html).not.toContain('priya@visitor.example');
  });

  test('a reference that matches nothing says so, with the form still there', async () => {
    const res = await get('/booking?ref=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    const html = await res.text();
    expect(res.status).toBe(404);
    expect(html).toContain('We can’t find a booking with the reference &lt;script&gt;alert(1)&lt;/scr');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('<label for="ref">Booking reference</label>');
  });
});
