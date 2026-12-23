#!/usr/bin/env bun
/**
 * Alderbank Repair Café — the booking desk.
 *
 * A small local handler for the demonstration. It belongs to this example,
 * not to One Front Door: the framework builds the static site in dist/,
 * and this serves that site and takes bookings against it.
 *
 * It does three things:
 *
 *   1. Serves dist/ as built.
 *   2. Shows availability as it stands now. Pages mark the parts that
 *      change with a pair of comments:
 *
 *          <!--live:sessions-->
 *          ::room[session-card]{each="sessions" class="session-card"}
 *          <!--/live:sessions-->
 *
 *      The build fills that from data/seed.json. The desk re-renders the
 *      very same directive, read from the page's own source, with today's
 *      bookings — same room, same HTML, fresher facts.
 *   3. Takes the booking form as an ordinary POST, and answers with an
 *      ordinary page: a redirect to the confirmation, or the form again
 *      with what went wrong.
 *
 * There is no client-side script anywhere. Everything works with
 * JavaScript switched off, because nothing was ever switched on.
 *
 *   bun server.js                 http://127.0.0.1:4178
 *   bun server.js --port 5000
 *
 * Fictional data only. It listens on this computer and nowhere else.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { extname, join, resolve, sep } from 'path';
// In a project of your own: import { ... } from 'one-front-door';
import { loadProjectRooms, renderRooms } from './lib/framework.js';
import seed from './data/seed.json';
import {
  ITEM_TYPES, book, bookingView, clock, dateLong, missingBookingView,
  normaliseRef, problemView, viewData,
} from './lib/cafe.js';
import { createStore } from './lib/store.js';

const ROOT = import.meta.dir;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

// No script may run on these pages, and forms may only post back here.
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

const MAX_FORM_BYTES = 16 * 1024;

/**
 * Find the live regions the pages declare, and the directive each one holds.
 * Returns Map<name, source>.
 */
function readLiveRegions(pagesDir) {
  const regions = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.md')) {
        const text = readFileSync(path, 'utf-8');
        for (const m of text.matchAll(/<!--live:([\w-]+)-->([\s\S]*?)<!--\/live:\1-->/g)) {
          regions.set(m[1], m[2].trim());
        }
      }
    }
  };
  walk(pagesDir);
  return regions;
}

/** Replace what sits between a page's <!--live:name--> comments. */
function fill(html, name, content) {
  const pattern = new RegExp(`(<!--live:${name}-->)[\\s\\S]*?(<!--/live:${name}-->)`);
  if (!pattern.test(html)) {
    throw new Error(`The built page has no <!--live:${name}--> region. Rebuild the site (bun run build).`);
  }
  return html.replace(pattern, (_, open, close) => `${open}\n${content}\n${close}`);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Put a new title on a page, keeping the " — Site name" the build gave it. */
function retitle(html, title) {
  return html.replace(/<title>([\s\S]*?)<\/title>/, (_, old) => {
    const site = old.includes(' — ') ? old.slice(old.lastIndexOf(' — ')) : '';
    return `<title>${escapeHtml(title)}${site}</title>`;
  });
}

/**
 * Build the booking desk.
 *
 * @param {object} [options]
 * @param {string} [options.dist] - the built site
 * @param {string} [options.bookingsFile] - where bookings are kept
 * @param {object} [options.store] - a store to use instead of the file
 * @returns {{ fetch: (req: Request) => Promise<Response>, store: object }}
 */
export function createDesk(options = {}) {
  const dist = resolve(options.dist || join(ROOT, 'dist'));
  const store = options.store ||
    createStore(options.bookingsFile || process.env.CAFE_BOOKINGS || join(ROOT, 'data', 'bookings.json'), seed);

  if (!existsSync(join(dist, 'index.html'))) {
    throw new Error(`There is no built site at ${dist}. Run \`bun run build\` first.`);
  }

  const rooms = loadProjectRooms(ROOT);
  const regions = readLiveRegions(join(ROOT, 'src', 'pages'));
  const live = (name, data) => renderRooms(regions.get(name), rooms, data);

  const respond = (html, status = 200, extra = {}) =>
    new Response(html, {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
        ...extra,
      },
    });

  const redirect = (location) =>
    new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });

  const builtPage = (slug) =>
    readFileSync(join(dist, slug === '/' ? '' : slug.slice(1), 'index.html'), 'utf-8');

  // ─── Pages ────────────────────────────────────────────────────────────

  // Pages with one part that depends on the bookings: how many slots are
  // left, and where to go when there are none.
  const LIVE_PAGES = {
    '/': 'next-session',
    '/sessions': 'sessions',
    '/sessions/without-booking': 'walk-in-next',
    '/what-we-fix/lamps': 'bring-lamp',
    '/what-we-fix/small-electricals': 'bring-small-electrical',
    '/what-we-fix/clothes-and-textiles': 'bring-clothing',
  };

  function livePage(slug) {
    const name = LIVE_PAGES[slug];
    const data = viewData(seed, store.read().bookings);
    return respond(fill(builtPage(slug), name, live(name, data)));
  }

  /**
   * The booking form, as it stands now.
   * `problem` is { kind, errors } when there is something to put right.
   */
  function bookPage({ values = {}, problem = null, status = 200, preselected = false } = {}) {
    const bookings = store.read().bookings;
    const form = {
      open: true,
      preselected,
      values: { ...values, token: values.token || crypto.randomUUID() },
      errors: problem ? problem.errors : {},
    };
    const data = viewData(seed, bookings, { form });
    let html = fill(builtPage('/book'), 'booking-form', live('booking-form', data));
    if (problem) {
      const summary = problemView(seed, bookings, problem.kind, problem.errors, problem.slot);
      html = fill(html, 'form-errors', renderRooms(
        '::room[form-errors]{from="problem" class="error-summary" label="There is a problem"}',
        rooms, { problem: summary }));
      html = retitle(html, `Problem: ${summary.title}`);
    }
    return respond(html, status);
  }

  function bookingPage(ref) {
    const booking = store.read().bookings.find(b => b.ref === ref);
    let html = builtPage('/booking');

    if (!booking) {
      const notice = missingBookingView(seed, ref);
      html = fill(html, 'booking', renderRooms(
        '::room[notice]{from="notice" class="notice" label="Booking not found"}', rooms, { notice }));
      return respond(retitle(html, notice.title), 404);
    }

    const ticket = bookingView(seed, booking);
    html = fill(html, 'booking', renderRooms(
      '::room[booking-ticket]{from="ticket" class="booking-ticket"}', rooms, { ticket }));
    html = fill(html, 'lookup',
      '<p>Looking for a different booking? <a href="/booking">Find a booking by its reference</a>.</p>');
    return respond(retitle(html,
      `Booking ${ticket.ref}: ${dateLong(booking.session)} at ${clock(booking.slot)}`));
  }

  // ─── The booking form, arriving ───────────────────────────────────────

  async function takeBooking(req, url) {
    const origin = req.headers.get('origin');
    if (origin && origin !== 'null' && new URL(origin).host !== url.host) {
      return respond('<!DOCTYPE html><title>Not allowed</title><p>This form can only be sent from this site.</p>', 403);
    }

    const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const length = Number(req.headers.get('content-length') || 0);
    let input = null;
    if (type === 'application/x-www-form-urlencoded' && length <= MAX_FORM_BYTES) {
      const body = await req.text();
      if (body.length <= MAX_FORM_BYTES) input = Object.fromEntries(new URLSearchParams(body));
    }
    if (!input) {
      return bookPage({ problem: { kind: 'unreadable', errors: {} }, status: 400 });
    }

    const result = book(seed, store, input);
    switch (result.status) {
      case 'booked':
      case 'duplicate':
        // Redirect, so refreshing the confirmation never sends the form again.
        return redirect(`/booking/${result.booking.ref}`);
      case 'taken':
        return bookPage({
          values: { ...result.values, slot: '' },
          problem: { kind: 'taken', errors: result.errors, slot: result.values.slot },
          status: 409,
        });
      case 'failed':
        return bookPage({ values: result.values, problem: { kind: 'failed', errors: {} }, status: 503 });
      default:
        return bookPage({ values: result.values, problem: { kind: 'invalid', errors: result.errors }, status: 422 });
    }
  }

  // ─── Everything else: the site as built ───────────────────────────────

  function staticFile(pathname) {
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { return null; }
    if (decoded.includes('\0')) return null;

    let file = resolve(join(dist, decoded));
    if (file !== dist && !file.startsWith(dist + sep)) return null;
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    else if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
    if (!existsSync(file) || !statSync(file).isFile()) return null;

    return new Response(readFileSync(file), {
      headers: {
        'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        ...SECURITY_HEADERS,
      },
    });
  }

  function notFound() {
    const page = join(dist, '404.html');
    return respond(existsSync(page) ? readFileSync(page, 'utf-8') : '<!DOCTYPE html><title>Not found</title><h1>Not found</h1>', 404);
  }

  async function route(req) {
    const url = new URL(req.url);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';
    const reading = req.method === 'GET' || req.method === 'HEAD';

    if (path === '/book' && req.method === 'POST') return takeBooking(req, url);
    if (!reading) {
      return respond('<!DOCTYPE html><title>Method not allowed</title><p>That address only answers ordinary page requests.</p>',
        405, { Allow: path === '/book' ? 'GET, HEAD, POST' : 'GET, HEAD' });
    }

    if (Object.hasOwn(LIVE_PAGES, path)) return livePage(path);
    if (path === '/book') {
      const item = url.searchParams.get('item');
      const itemType = ITEM_TYPES.some(t => t.value === item) ? item : '';
      return bookPage({ values: { itemType }, preselected: true });
    }
    if (path === '/booking') {
      if (!url.searchParams.has('ref')) return staticFile('/booking') || notFound();
      const ref = normaliseRef(url.searchParams.get('ref'));
      const known = ref && store.read().bookings.some(b => b.ref === ref);
      // What they typed goes back on the page as text, never into a redirect.
      return known ? redirect(`/booking/${ref}`) : bookingPage(ref || url.searchParams.get('ref').trim().slice(0, 24));
    }
    if (path.startsWith('/booking/')) {
      const given = path.slice('/booking/'.length);
      const ref = normaliseRef(given);
      if (ref && ref !== given) return redirect(`/booking/${ref}`);
      return bookingPage(ref || given.slice(0, 24));
    }

    return staticFile(path) || notFound();
  }

  return {
    store,
    async fetch(req) {
      try {
        return await route(req);
      } catch (err) {
        console.error(`  ✗ ${req.method} ${new URL(req.url).pathname}: ${err.message}`);
        return respond(
          '<!DOCTYPE html><html lang="en-GB"><title>Something went wrong</title><h1>Something went wrong</h1>' +
          '<p>The booking desk hit a problem and nothing was booked. <a href="/">Go back to the front door</a>.</p></html>',
          500);
      }
    },
  };
}

// ─── Run it ─────────────────────────────────────────────────────────────

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const flag = argv.indexOf('--port');
  const port = Number.parseInt(flag !== -1 ? argv[flag + 1] : (process.env.PORT || '4178'), 10);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('\n  ✗ --port needs a number between 0 and 65535.\n');
    process.exit(1);
  }

  let desk;
  try {
    desk = createDesk();
  } catch (err) {
    console.error(`\n  ✗ ${err.message}\n`);
    process.exit(1);
  }

  const server = Bun.serve({ hostname: '127.0.0.1', port, fetch: desk.fetch });
  const state = desk.store.read();
  console.log(`\n▸ Alderbank Repair Café — booking desk (demonstration, fictional data)\n`);
  console.log(`  Open        http://127.0.0.1:${server.port}/`);
  console.log(`  Bookings    ${desk.store.file}  (${state.bookings.length} so far, scenario "${state.scenario || 'seed'}")`);
  console.log(`  Reset       bun run reset   (works while this is running)`);
  console.log(`  Stop        Ctrl+C\n`);
}
