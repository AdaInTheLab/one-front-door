#!/usr/bin/env bun
/**
 * Drive the café in a real browser, the way three kinds of visitor would.
 *
 *   keyboard   Every journey is made with key presses only: Tab, Enter,
 *              Space, the arrow keys and typing. Nothing is clicked, and
 *              no page script is used to move focus or submit a form.
 *   no script  The same journeys again with the browser's JavaScript
 *              switched off.
 *   machine    axe-core on every page and state, at a desktop and a phone
 *              width; a reflow check at 320px; and the accessibility tree
 *              the browser hands to assistive technology, written out.
 *
 * It starts its own copy of the booking desk on a spare port, with its own
 * scratch build and bookings file, so it never touches a demo you have
 * running. It uses the Chrome or Edge already on this computer, headless,
 * with a throwaway profile.
 *
 *   bun run check:browser
 *
 * Writes docs/evidence/browser-checks.{json,md}, docs/evidence/ax-*.txt and
 * docs/screenshots/*.png. Exits 1 if a journey fails or axe finds a
 * violation.
 *
 * This is not a screen reader. The accessibility tree shows what a screen
 * reader is given; it does not show what one says.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { release, tmpdir } from 'os';
import { join, resolve } from 'path';
import { build } from '../lib/framework.js';
import seed from '../data/seed.json';
import { book, whereLine } from '../lib/cafe.js';
import { createDesk } from '../server.js';

const ROOT = resolve(import.meta.dir, '..');
const EVIDENCE = join(ROOT, 'docs', 'evidence');
const SHOTS = join(ROOT, 'docs', 'screenshots');
const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Where focus is once the page has settled. The browser applies `autofocus`
 * a moment after the page loads, so one look straight away can be too early
 * on a busy machine. Nothing here moves focus: it only waits to see it.
 */
async function focusOnceSettled(tab, id, ms = 2000) {
  const until = Date.now() + ms;
  let active = await tab.active();
  while (active?.id !== id && Date.now() < until) {
    await sleep(50);
    active = await tab.active();
  }
  return active;
}

// ─── Find and start a browser ───────────────────────────────────────────

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ];
  return candidates.find(p => p && existsSync(p));
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.next = 0;
    this.pending = new Map();
    this.listeners = new Set();
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== undefined) {
        const waiting = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (!waiting) return;
        if (msg.error) waiting.reject(new Error(`${waiting.method}: ${msg.error.message}`));
        else waiting.resolve(msg.result);
      } else {
        for (const listener of [...this.listeners]) listener(msg);
      }
    };
  }

  send(method, params = {}, sessionId) {
    const id = ++this.next;
    return new Promise((resolvePromise, reject) => {
      this.pending.set(id, { resolve: resolvePromise, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  /** Resolve on the next `method` event for a session. */
  wait(method, sessionId, timeout = 8000) {
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        reject(new Error(`Timed out waiting for ${method}`));
      }, timeout);
      const listener = (msg) => {
        if (msg.method === method && msg.sessionId === sessionId) {
          clearTimeout(timer);
          this.listeners.delete(listener);
          resolvePromise(msg.params);
        }
      };
      this.listeners.add(listener);
    });
  }
}

async function launchBrowser() {
  const exe = findBrowser();
  if (!exe) {
    throw new Error('No Chrome, Chromium or Edge found. Set CHROME_PATH to a browser and try again.');
  }
  const profile = mkdtempSync(join(tmpdir(), 'cafe-browser-'));
  const proc = Bun.spawn([
    exe, '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank',
  ], { stdout: 'ignore', stderr: 'ignore' });

  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  if (!existsSync(portFile)) {
    proc.kill();
    throw new Error('The browser started but never opened its DevTools port.');
  }
  const [port, path] = readFileSync(portFile, 'utf-8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port.trim()}${path.trim()}`);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('Could not reach the browser.')); });
  const cdp = new Cdp(ws);
  const version = await cdp.send('Browser.getVersion');

  return {
    cdp,
    product: version.product,
    async close() {
      try { await cdp.send('Browser.close'); } catch { /* already gone */ }
      await Promise.race([proc.exited, sleep(3000)]);
      proc.kill();
      await sleep(300);
      try { rmSync(profile, { recursive: true, force: true }); } catch { /* the OS will clear it */ }
    },
  };
}

// ─── One tab, driven by keys ────────────────────────────────────────────

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
};

// What has focus, and whether you can see that it has.
const ACTIVE = `(() => {
  const e = document.activeElement;
  if (!e || e === document.body || e === document.documentElement) return null;
  const text = (n) => (n ? n.innerText || n.textContent || '' : '').replace(/\\s+/g, ' ').trim();
  const isChoice = e.matches('input[type=radio], input[type=checkbox]');
  const ringOn = isChoice && e.closest('li') ? e.closest('li') : e;
  const style = getComputedStyle(ringOn);
  const label = e.labels && e.labels[0] ? text(e.labels[0]) : '';
  return {
    tag: e.tagName.toLowerCase(),
    type: e.getAttribute('type') || '',
    id: e.id || '',
    field: e.getAttribute('name') || '',
    name: label || e.getAttribute('aria-label') || text(e) || e.value || '',
    href: e.getAttribute('href') || '',
    inMain: Boolean(e.closest('main')),
    checked: Boolean(e.checked),
    value: 'value' in e ? String(e.value) : '',
    ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
  };
})()`;

class Tab {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.keys = 0;
  }

  send(method, params) { return this.cdp.send(method, params, this.sessionId); }

  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`In the page: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  }

  async goto(url) {
    const loaded = this.cdp.wait('Page.loadEventFired', this.sessionId);
    await this.send('Page.navigate', { url });
    await loaded;
    await sleep(120);
  }

  /** Do something that should load a new page, and wait for it. */
  async navigating(action) {
    const loaded = this.cdp.wait('Page.loadEventFired', this.sessionId);
    await action();
    await loaded;
    await sleep(150);
  }

  async press(name, { modifiers = 0, commands } = {}) {
    const key = KEYS[name] || { key: name, code: `Key${name.toUpperCase()}`, windowsVirtualKeyCode: name.toUpperCase().charCodeAt(0) };
    const { text, ...rest } = key;
    await this.send('Input.dispatchKeyEvent', {
      type: text && !modifiers ? 'keyDown' : 'rawKeyDown', ...rest, ...(text && !modifiers ? { text } : {}), modifiers,
      ...(commands ? { commands } : {}),
    });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...rest, modifiers });
    this.keys++;
    await sleep(25);
  }

  async type(text) {
    for (const ch of text) {
      await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch });
      await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
      this.keys++;
    }
    await sleep(25);
  }

  active() { return this.eval(ACTIVE); }

  /**
   * Press Tab until `match(focused)` is true. Returns what was found, how
   * many presses it took, and everything focus passed through on the way.
   */
  async tabTo(match, limit = 80) {
    const passed = [];
    for (let presses = 1; presses <= limit; presses++) {
      await this.press('Tab');
      const now = await this.active();
      if (!now) continue;
      passed.push(now);
      if (match(now)) return { found: now, presses, passed };
    }
    return { found: null, presses: limit, passed };
  }

  path() { return this.eval('location.pathname + location.search + location.hash'); }
  title() { return this.eval('document.title'); }
  text(selector = 'body') {
    return this.eval(`(document.querySelector(${JSON.stringify(selector)})?.innerText || '').replace(/\\s+/g, ' ').trim()`);
  }

  async viewport(metrics) {
    await this.send('Emulation.setDeviceMetricsOverride', metrics);
  }

  /** Ask for the light or the dark colour scheme, as a visitor's system would. */
  async scheme(value) {
    await this.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
  }

  /**
   * Wait for the page's own motion to finish: the cross-page transition, the
   * lamp flicker, the ticket printing out. Only watches; it changes nothing.
   * Animations tied to scrolling never finish and are left alone.
   */
  async settle(limit = 4000) {
    await this.eval(`Promise.race([
      new Promise(done => setTimeout(done, ${limit})),
      (async () => {
        await document.fonts.ready;
        for (let pass = 0; pass < 3; pass++) {
          const moving = document.getAnimations().filter(a =>
            a.timeline === document.timeline && a.playState !== 'finished' &&
            Number.isFinite(a.effect?.getComputedTiming().endTime));
          if (!moving.length) break;
          await Promise.all(moving.map(a => a.finished.catch(() => {})));
        }
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      })(),
    ]).then(() => true)`);
  }

  async screenshot(name, { full = false } = {}) {
    await this.settle();
    const params = { format: 'png' };
    if (full) {
      const { cssContentSize } = await this.send('Page.getLayoutMetrics');
      params.captureBeyondViewport = true;
      params.clip = { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 };
    }
    const { data } = await this.send('Page.captureScreenshot', params);
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    return `docs/screenshots/${name}.png`;
  }
}

async function openTab(cdp) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const tab = new Tab(cdp, sessionId);
  await tab.send('Page.enable');
  await tab.send('Runtime.enable');
  await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await tab.viewport(DESKTOP);
  // Say which colour scheme is wanted, so the run does not inherit whichever
  // one the computer it happens to run on is set to.
  await tab.scheme('light');
  return tab;
}

// ─── Journeys ───────────────────────────────────────────────────────────

/** Collects what a journey did and whether each expectation held. */
function journey(name, task) {
  const steps = [];
  return {
    name,
    task,
    steps,
    note(what) { steps.push({ what }); },
    expect(what, ok, detail = '') {
      steps.push({ what, ok: Boolean(ok), ...(detail ? { detail: String(detail) } : {}) });
      return Boolean(ok);
    },
    get passed() { return steps.every(s => s.ok !== false); },
  };
}

const named = (pattern) => (f) => pattern.test(f.name);

/** Tab to a link or button by its name, check it is visibly focused, press Enter. */
async function follow(tab, j, pattern, { loads = true } = {}) {
  const { found, presses } = await tab.tabTo(named(pattern));
  if (!j.expect(`Tab to “${found ? found.name : pattern}” (${presses} Tab presses)`, found, 'never received focus')) return false;
  j.expect(`“${found.name}” shows a focus ring`, found.ring);
  if (loads) await tab.navigating(() => tab.press('Enter'));
  else { await tab.press('Enter'); await sleep(120); }
  return true;
}

/**
 * Fill in the booking form from wherever focus is, with keys only, and
 * press the button. `slot` is the label of the time to choose; arrow keys
 * are used to reach it from wherever the browser first lands in the group.
 */
async function fillAndSubmit(tab, j, { slot, item = null, details, name, email }) {
  if (slot) {
    const first = await tab.tabTo((f) => f.field === 'slot');
    if (!j.expect(`Tab into the times (lands on ${first.found?.name})`, first.found)) return false;
    j.expect('The time under focus shows a focus ring', first.found.ring);
    await tab.press('Space');
    let now = await tab.active();
    for (let i = 0; i < 12 && !now.name.startsWith(slot); i++) {
      await tab.press('ArrowDown');
      now = await tab.active();
    }
    j.expect(`Choose ${slot} with Space and the arrow keys`, now.name.startsWith(slot) && now.checked, `on ${now.name}`);
  }

  const kind = await tab.tabTo((f) => f.field === 'itemType');
  if (!j.expect(`Tab to “Kind of item” (lands on ${kind.found?.name})`, kind.found)) return false;
  if (item) {
    let now = kind.found;
    if (!now.checked) { await tab.press('Space'); now = await tab.active(); }
    for (let i = 0; i < 6 && !now.name.startsWith(item); i++) {
      await tab.press('ArrowDown');
      now = await tab.active();
    }
    j.expect(`Choose “${item}”`, now.name.startsWith(item) && now.checked, `on ${now.name}`);
  } else {
    j.expect(`“${kind.found.name}” is already chosen`, kind.found.checked);
  }

  for (const [id, value] of [['details', details], ['name', name], ['email', email]]) {
    const field = await tab.tabTo((f) => f.id === id);
    if (!j.expect(`Tab to “${field.found?.name}”`, field.found)) return false;
    j.expect(`“${field.found.name}” shows a focus ring`, field.found.ring);
    if (field.found.value) await tab.press('a', { modifiers: 2, commands: ['selectAll'] });
    await tab.type(value);
  }

  const button = await tab.tabTo((f) => f.tag === 'button');
  if (!j.expect(`Tab to the “${button.found?.name}” button`, button.found && /Book this slot/.test(button.found.name))) return false;
  j.expect('The button shows a focus ring', button.found.ring);
  await tab.navigating(() => tab.press('Enter'));
  return true;
}

async function expectConfirmation(tab, j, { when, arrive }) {
  const path = await tab.path();
  j.expect('Lands on a confirmation with its own address', /^\/booking\/ARC-[A-Z0-9]{6}$/.test(path), path);
  const ticket = await tab.text('.booking-ticket');
  j.expect(`It says what was booked: “You’re booked: ${when}”`, ticket.includes(`You’re booked: ${when}`), ticket.slice(0, 90));
  j.expect('It says where: the room, the hall and the street', ticket.includes(whereLine(seed)));
  j.expect(`It says what happens next, and when to arrive (${arrive})`, ticket.includes('What happens next') && ticket.includes(`by ${arrive}`));
  j.expect('The page title names the booking', (await tab.title()).startsWith('Booking ARC-'), await tab.title());
  return path;
}

const LAMP = { details: 'Table lamp flickers, then goes off.', name: 'Sam Tester', email: 'sam@visitor.example' };

async function runJourneys(tab, desk, base, mode) {
  const results = [];
  const run = async (name, task, body) => {
    const j = journey(name, task);
    const before = tab.keys;
    try {
      await body(j);
    } catch (err) {
      j.expect('The journey ran to the end', false, err.message);
    }
    results.push({ name: j.name, task: j.task, passed: j.passed, keyPresses: tab.keys - before, steps: j.steps });
    console.log(`    ${j.passed ? '✓' : '✗'} ${name}`);
    if (!j.passed) for (const s of j.steps.filter(x => x.ok === false)) console.log(`        ✗ ${s.what}${s.detail ? ` — ${s.detail}` : ''}`);
  };
  const shot = (name, options) => (mode === 'keyboard' ? tab.screenshot(name, options) : null);

  // A ── From the homepage: next session, lamp policy, book a slot ──────
  await run('A. Homepage to a booked slot',
    'From the homepage, find the next session, check that table lamps are accepted, and book a slot.',
    async (j) => {
      desk.store.reset('seed');
      await tab.goto(`${base}/`);
      const home = await tab.text('main');
      j.expect('The homepage says when the next session is', home.includes('Saturday 16 January 2027') && home.includes('10am to 1pm'));
      j.expect('…and where, down to the room', home.includes(whereLine(seed)));
      await shot('01-home');

      await tab.press('Tab');
      const skip = await tab.active();
      j.expect('First Tab lands on “Skip to main content”', skip?.name === 'Skip to main content' && skip.ring);
      await tab.press('Enter');
      await tab.press('Tab');
      const afterSkip = await tab.active();
      j.expect('The skip link moves focus into the main content', afterSkip?.inMain, afterSkip?.name);

      if (!await follow(tab, j, /^Check what we fix$/)) return;
      j.expect('Arrives at What we fix', (await tab.path()) === '/what-we-fix');
      if (!await follow(tab, j, /^Lamps and lighting$/)) return;
      const lamps = await tab.text('main');
      j.expect('The lamps page says table lamps are accepted', lamps.includes('Table lamps, bedside lamps and desk lamps'));
      j.expect('…and what to bring', lamps.includes('What to bring') && lamps.includes('The bulb it normally uses'));
      await shot('02-lamps');

      if (!await follow(tab, j, /^Book a slot on Saturday 16 January$/)) return;
      j.expect('Arrives at the booking form with “Lamp or light” in the address', (await tab.path()).startsWith('/book?item=lamp'), await tab.path());
      j.expect('The form says it is a demonstration before anything is sent', (await tab.text('main')).includes('This is a demonstration.'));
      j.expect('It says in words that the lamp is already chosen, and when to arrive',
        (await tab.text('.booking-form')).includes('“Lamp or light” is already chosen for you') &&
        (await tab.text('.booking-form')).includes('Please arrive 10 minutes before yours'));
      if (!await fillAndSubmit(tab, j, { slot: '11:00am', ...LAMP })) return;
      const path = await expectConfirmation(tab, j, { when: 'Saturday 16 January 2027 at 11:00am', arrive: '10:50am' });
      await shot('04-confirmation');

      await tab.navigating(() => tab.send('Page.reload'));
      j.expect('The confirmation survives a refresh', (await tab.path()) === path &&
        (await tab.text('.booking-ticket')).includes('You’re booked: Saturday 16 January 2027 at 11:00am'));
      await tab.goto(`${base}/`);
      j.expect('The homepage now shows one slot fewer', (await tab.text('main')).includes('1 of 6 bookable slots left'));
    });

  // B ── From a deep link ────────────────────────────────────────────────
  await run('B. Deep link to the booking page',
    'From /what-we-fix/lamps, work out where you are, find what to bring, and reach the booking page.',
    async (j) => {
      desk.store.reset('seed');
      await tab.goto(`${base}/what-we-fix/lamps`);
      j.expect('The page title says what and whose it is', (await tab.title()) === 'Lamps and lighting — Alderbank Repair Café', await tab.title());
      const crumbs = await tab.eval(`[...document.querySelectorAll('.breadcrumb-list li')].map(li => li.innerText.trim()).join(' > ')`);
      j.expect('A breadcrumb says where the page sits', crumbs === 'Home > What we fix > Lamps and lighting', crumbs);
      const section = await tab.eval(`document.querySelector('nav[aria-label="Main"] a[aria-current]')?.innerText`);
      j.expect('The menu marks the section it belongs to', section === 'What we fix', section);
      const bring = await tab.eval(`(() => { const h = document.getElementById('what-to-bring'); return h ? h.innerText + ': ' + h.nextElementSibling.innerText.replace(/\\s+/g, ' ') : ''; })()`);
      j.expect('“What to bring” is a heading with a list under it', bring.startsWith('What to bring: The lamp itself') && bring.includes('The bulb it normally uses'), bring.slice(0, 80));
      if (!await follow(tab, j, /^Book a slot on Saturday 16 January$/)) return;
      j.expect('Arrives at the booking page', (await tab.path()).startsWith('/book?item=lamp'), await tab.path());
      j.expect('“Lamp or light” is already chosen', await tab.eval(`document.getElementById('item-lamp').checked`));
    });

  // C ── A full session, and a slot that goes while you are typing ───────
  await run('C1. The next session is full',
    'Try to book the next session when every slot is taken, and recover using what the page says.',
    async (j) => {
      desk.store.reset('full');
      await tab.goto(`${base}/`);
      const home = await tab.text('main');
      j.expect('The homepage says the session is full', home.includes('All bookable slots are taken'));
      j.expect('…and names the next date with slots', home.includes('The next date with bookable slots is Saturday 6 February'));
      await shot('05-home-session-full');

      if (!await follow(tab, j, /^Come without a booking on Saturday 16 January$/)) return;
      const walkIn = await tab.text('main');
      j.expect('The walk-in page explains arriving without a booking', (await tab.path()) === '/sessions/without-booking' &&
        walkIn.includes('seen in the order they arrive') && walkIn.includes('12:15pm'));

      await tab.goto(`${base}/`);
      if (!await follow(tab, j, /^Book a slot on Saturday 6 February instead$/)) return;
      j.expect('Arrives at the form, at the February date', (await tab.path()) === '/book#session-2027-02-06');
      j.expect('The form says the January date is full',
        (await tab.text('.booking-form')).includes('Every bookable slot on this date is taken.'));
      await shot('06-form-session-full');
      if (!await fillAndSubmit(tab, j, { slot: '10:30am', item: 'Lamp or light', ...LAMP })) return;
      await expectConfirmation(tab, j, { when: 'Saturday 6 February 2027 at 10:30am', arrive: '10:20am' });
    });

  await run('C2. The slot is taken while the form is being filled in',
    'Choose a slot that someone else books first, and recover using what the page says.',
    async (j) => {
      desk.store.reset('seed');
      await tab.goto(`${base}/book?item=lamp`);
      // Someone else books 11:00am after this page was loaded.
      const other = book(seed, desk.store, {
        token: 'someone-else-0001', slot: '2027-01-16T11:00', itemType: 'clothing',
        details: 'Coat zip.', name: 'Kit Other', email: 'kit@visitor.example',
      });
      j.expect('(Behind the page’s back, another visitor books 11:00am)', other.status === 'booked');

      if (!await fillAndSubmit(tab, j, { slot: '11:00am', ...LAMP })) return;
      j.expect('The page title leads with the problem', (await tab.title()).startsWith('Problem: That slot has just been taken'), await tab.title());
      const focus = await focusOnceSettled(tab, 'problem-title');
      j.expect('Focus is on the heading “That slot has just been taken”', focus?.id === 'problem-title', focus?.name);
      const summary = await tab.text('.error-summary');
      j.expect('It says nothing was booked', summary.includes('Nothing has been booked for you yet'));
      j.expect('It lists what is still free', summary.includes('Still free: Saturday 16 January (12:30pm); Saturday 6 February'));
      j.expect('It offers coming without a booking, as a link', await tab.eval(`Boolean(document.querySelector('.error-summary a[href="/sessions/without-booking"]'))`));
      const kept = await tab.eval(`[document.getElementById('name').value, document.getElementById('email').value, document.getElementById('details').value, document.getElementById('item-lamp').checked].join('|')`);
      j.expect('Everything already typed is still in the form', kept === `${LAMP.name}|${LAMP.email}|${LAMP.details}|true`, kept);
      await shot('07-slot-taken');

      await tab.press('Tab');
      const link = await tab.active();
      j.expect('Next Tab is the link to choose another time', /^Choose another time on Saturday 16 January$/.test(link?.name || ''), link?.name);
      await tab.press('Enter');
      await sleep(150);
      const landed = await tab.active();
      j.expect('Following it puts focus on a time that is still free', landed?.id === 'slot-2027-01-16-1230', landed?.name);
      await tab.press('Space');
      j.expect('Space chooses 12:30pm', (await tab.active())?.checked);
      const button = await tab.tabTo((f) => f.tag === 'button');
      j.expect('Tab to the “Book this slot” button', button.found);
      await tab.navigating(() => tab.press('Enter'));
      await expectConfirmation(tab, j, { when: 'Saturday 16 January 2027 at 12:30pm', arrive: '12:20pm' });
      await shot('08-recovered-confirmation');
    });

  await run('C3. The last slots on that date go while the form is being filled in',
    'Choose a slot, lose it and every other slot that day, and recover using what the page says.',
    async (j) => {
      desk.store.reset('seed');
      await tab.goto(`${base}/book?item=lamp`);
      for (const [n, slot] of [['0002', '2027-01-16T11:00'], ['0003', '2027-01-16T12:30']]) {
        book(seed, desk.store, {
          token: `someone-else-${n}`, slot, itemType: 'clothing',
          details: 'Coat zip.', name: 'Kit Other', email: 'kit@visitor.example',
        });
      }
      j.expect('(Behind the page’s back, other visitors book both remaining times on 16 January)',
        desk.store.read().bookings.length === 7);

      if (!await fillAndSubmit(tab, j, { slot: '11:00am', ...LAMP })) return;
      const summary = await tab.text('.error-summary');
      j.expect('It says the whole date has gone, and that nothing was booked',
        summary.includes('Saturday 16 January now has no bookable slots left') && summary.includes('Nothing has been booked for you yet'));
      await tab.press('Tab');
      const link = await tab.active();
      j.expect('Next Tab is a link that names the date it leads to', link?.name === 'Choose a time on Saturday 6 February instead', link?.name);
      await tab.press('Tab');
      const walkIn = await tab.active();
      j.expect('The Tab after that is the link to come without a booking on 16 January',
        /^Or come without a booking on Saturday 16 January/.test(walkIn?.name || ''), walkIn?.name);
      await tab.press('Tab', { modifiers: 8 }); // Shift+Tab, back to the first link
      await tab.press('Enter');
      await sleep(150);
      const landed = await tab.active();
      j.expect('Following the first link puts focus on a free time on 6 February', landed?.id === 'slot-2027-02-06-1030', landed?.name);
      const dateInView = await tab.eval(`(() => { const r = document.getElementById('session-2027-02-06').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`);
      j.expect('…with the date it belongs to still on screen', dateInView);
      await tab.press('Space');
      const button = await tab.tabTo((f) => f.tag === 'button');
      j.expect('Tab to the “Book this slot” button', button.found);
      await tab.navigating(() => tab.press('Enter'));
      await expectConfirmation(tab, j, { when: 'Saturday 6 February 2027 at 10:30am', arrive: '10:20am' });
    });

  // D ── Reopen a confirmation ───────────────────────────────────────────
  await run('D. Reopen a confirmation',
    'Reopen an existing booking and find its date, location and next step.',
    async (j) => {
      desk.store.reset('seed');
      await tab.goto(`${base}/`);
      if (!await follow(tab, j, /^Find your booking$/)) return;
      j.expect('The home page leads to the place to look a booking up', (await tab.path()) === '/booking', await tab.path());
      const example = await tab.text('main');
      j.expect('The example reference shown is not anybody’s booking', example.includes('ARC-AB12CD') && !example.includes('ARC-4T9KMW'));
      const field = await tab.tabTo((f) => f.id === 'ref');
      if (!j.expect(`Tab to “${field.found?.name}”`, field.found?.name === 'Booking reference')) return;
      await tab.type('arc 4t9kmw');
      await tab.navigating(() => tab.press('Enter'));
      j.expect('A loosely typed reference still finds the booking', (await tab.path()) === '/booking/ARC-4T9KMW', await tab.path());
      const ticket = await tab.text('.booking-ticket');
      j.expect('Date and time', ticket.includes('Saturday 16 January 2027 at 10:00am'));
      j.expect('Location', ticket.includes(whereLine(seed)));
      j.expect('Next step', ticket.includes('What happens next') && ticket.includes('give your name at the welcome table'));
      j.expect('A link onward to directions', await tab.eval(`Boolean(document.querySelector('.booking-ticket a[href="/visit"]'))`));

      await tab.goto(`${base}/booking?ref=ARC-NOPE99`);
      const missing = await tab.text('main');
      j.expect('An unknown reference says so and keeps the form', missing.includes('We can’t find a booking with the reference ARC-NOPE99') &&
        await tab.eval(`Boolean(document.getElementById('ref'))`));
      j.expect('…with focus on that message', (await focusOnceSettled(tab, 'notice-title'))?.id === 'notice-title');
    });

  // E ── Invalid input ───────────────────────────────────────────────────
  await run('E. An answer the desk can’t accept',
    'Send the form with an email address that is not one, then put it right.',
    async (j) => {
      desk.store.reset('seed');
      await tab.goto(`${base}/book`);
      const empty = await tab.tabTo((f) => f.tag === 'button');
      j.expect('Tab to the button with nothing filled in', empty.found);
      await tab.navigating(() => tab.press('Enter'));
      const all = await tab.eval(`[...document.querySelectorAll('.error-summary li a')].map(a => a.innerText.trim())`);
      j.expect('An empty form comes back with every problem in one list', all.length === 5 &&
        all[0] === 'Choose a time' && all[4] === 'Enter your email address', all.join(' / '));
      j.expect('…with focus on its heading', (await focusOnceSettled(tab, 'problem-title'))?.id === 'problem-title');
      await tab.press('Tab');
      await tab.press('Enter');
      await sleep(150);
      const firstFree = await tab.active();
      j.expect('“Choose a time” leads to the first time that is free', firstFree?.id === 'slot-2027-01-16-1100', firstFree?.name);

      await tab.goto(`${base}/book`);
      if (!await fillAndSubmit(tab, j, { slot: '12:30pm', item: 'Lamp or light', ...LAMP, email: 'sam@visitor' })) return;
      j.expect('The page title leads with the problem', (await tab.title()).startsWith('Problem: There is a problem with your booking'), await tab.title());
      j.expect('Focus is on the heading of the list of problems', (await focusOnceSettled(tab, 'problem-title'))?.id === 'problem-title');
      await shot('09-invalid-email');
      await tab.press('Tab');
      const link = await tab.active();
      j.expect('The list links to the answer to change', link?.href === '#email', `${link?.name} → ${link?.href}`);
      await tab.press('Enter');
      await sleep(150);
      const email = await tab.active();
      j.expect('Following it puts focus in “Email address”, which still holds what was typed', email?.id === 'email' && email.value === 'sam@visitor');
      const described = await tab.eval(`(() => { const e = document.getElementById('email'); return e.getAttribute('aria-invalid') + ' | ' + e.getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id).innerText).join(' '); })()`);
      j.expect('The field is marked invalid and described by the message', described.startsWith('true | ') && described.includes('Problem: Enter an email address in the usual form'), described);
      j.expect('The time chosen earlier is still chosen', await tab.eval(`document.getElementById('slot-2027-01-16-1230').checked`));

      await tab.press('a', { modifiers: 2, commands: ['selectAll'] });
      await tab.type('sam@visitor.example');
      await tab.navigating(() => tab.press('Enter'));
      await expectConfirmation(tab, j, { when: 'Saturday 16 January 2027 at 12:30pm', arrive: '12:20pm' });
    });

  // F ── A failed request ────────────────────────────────────────────────
  await run('F. The booking can’t be saved',
    'Send a good booking when the desk can’t save it, then try again once it can.',
    async (j) => {
      desk.store.reset('broken');
      await tab.goto(`${base}/book?item=lamp`);
      if (!await fillAndSubmit(tab, j, { slot: '11:00am', ...LAMP })) return;
      const summary = await tab.text('.error-summary');
      j.expect('The page says the booking was not saved', summary.includes('We couldn’t save your booking') && summary.includes('nothing has been booked'));
      j.expect('It says what to do: try again, phone, or walk in', summary.includes('Try once more') && summary.includes('01632 960 417') &&
        await tab.eval(`Boolean(document.querySelector('.error-summary a[href="/sessions/without-booking"]'))`));
      j.expect('The chosen time and the answers are kept', await tab.eval(
        `document.getElementById('slot-2027-01-16-1100').checked && document.getElementById('name').value === 'Sam Tester'`));
      await shot('10-could-not-save');

      desk.store.reset('seed');
      j.note('(The desk is put right: bun run reset)');
      const button = await tab.tabTo((f) => f.tag === 'button');
      j.expect('Tab to the “Book this slot” button and press it again', button.found);
      await tab.navigating(() => tab.press('Enter'));
      await expectConfirmation(tab, j, { when: 'Saturday 16 January 2027 at 11:00am', arrive: '10:50am' });
    });

  return results;
}

// ─── Machine checks ─────────────────────────────────────────────────────

const AXE_SOURCE = () => readFileSync(join(ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf-8');

async function axe(tab) {
  await tab.settle(); // contrast is measured on the finished page, not mid-fade
  await tab.eval(`${AXE_SOURCE()}; true`);
  return tab.eval(`axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    resultTypes: ['violations', 'incomplete'],
  }).then(r => ({
    version: r.testEngine.version,
    passes: r.passes.length,
    violations: r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map(n => n.target.join(' ')) })),
    incomplete: r.incomplete.map(v => ({ id: v.id, help: v.help, nodes: v.nodes.map(n => n.target.join(' ')) })),
  }))`);
}

// Layout facts a narrow screen and a finger depend on.
const LAYOUT = `(() => {
  const small = [];
  for (const e of document.querySelectorAll('nav[aria-label="Main"] a, .site-name, .button, button, input:not([type=hidden]), textarea, ul.slots li, ul.choices li')) {
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (e.matches('input[type=radio]')) continue; // its whole row is the target
    if (r.width < 24 || r.height < 24) small.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  return {
    scrollsSideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    width: document.documentElement.clientWidth,
    smallTargets: small,
  };
})()`;

const SKIP_ROLES = new Set(['none', 'generic', 'InlineTextBox', 'LineBreak', 'StaticText', 'RootWebArea', 'ListMarker', 'LabelText', 'Legend']);

/** The accessibility tree, as an indented outline in reading order. */
async function axOutline(tab) {
  await tab.send('Accessibility.enable');
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  const byId = new Map(nodes.map(n => [n.nodeId, n]));
  const root = nodes.find(n => !n.parentId) || nodes[0];
  const lines = [];
  const prop = (node, name) => node.properties?.find(p => p.name === name)?.value?.value;
  const textUnder = (node) => {
    if (node.role?.value === 'StaticText') return node.name?.value || '';
    return (node.childIds || []).map(id => textUnder(byId.get(id))).join('');
  };
  const walk = (node, depth) => {
    if (!node) return;
    const role = node.role?.value;
    let next = depth;
    if (!node.ignored && !SKIP_ROLES.has(role)) {
      let name = node.name?.value || '';
      if (!name && ['paragraph', 'listitem', 'term', 'definition'].includes(role)) name = textUnder(node);
      name = name.replace(/\s+/g, ' ').trim();
      if (name.length > 110) name = `${name.slice(0, 107)}…`;
      const facts = [];
      if (role === 'heading') facts.push(`level ${prop(node, 'level')}`);
      for (const flag of ['checked', 'disabled', 'required', 'focused']) {
        const v = prop(node, flag);
        if (v === true || v === 'true') facts.push(flag);
      }
      const invalid = prop(node, 'invalid');
      if (invalid && invalid !== 'false') facts.push('invalid');
      const described = node.description?.value;
      if (described) facts.push(`described: “${described.replace(/\s+/g, ' ').trim()}”`);
      const empty = !name && ['paragraph', 'list', 'listitem'].includes(role) && role !== 'list';
      if (!empty) {
        lines.push(`${'  '.repeat(depth)}${role}${name ? ` “${name}”` : ''}${facts.length ? `  [${facts.join(', ')}]` : ''}`);
        next = depth + 1;
      }
    }
    for (const id of node.childIds || []) walk(byId.get(id), next);
  };
  walk(root, 0);
  return lines.join('\n');
}

const AXE_RUNS = ['desktop', 'phone', 'dark'];

async function runMachineChecks(tab, desk, base) {
  const staticPages = ['/', '/sessions', '/sessions/without-booking', '/what-we-fix', '/what-we-fix/lamps',
    '/what-we-fix/small-electricals', '/what-we-fix/clothes-and-textiles', '/what-we-fix/cannot-accept',
    '/visit', '/about', '/book', '/booking', '/no-such-page'];

  // States a visitor can reach. Each is set up, then inspected.
  const quiet = journey('setup', '');
  const states = [
    ...staticPages.map(path => ({ label: path === '/no-such-page' ? '/no-such-page (not found)' : path, setup: async () => { desk.store.reset('seed'); await tab.goto(base + path); } })),
    { label: '/ (next session full)', setup: async () => { desk.store.reset('full'); await tab.goto(`${base}/`); } },
    { label: '/book (next session full)', outline: 'ax-book-session-full', setup: async () => { desk.store.reset('full'); await tab.goto(`${base}/book`); } },
    { label: '/booking/ARC-4T9KMW (confirmation)', outline: 'ax-confirmation', setup: async () => { desk.store.reset('seed'); await tab.goto(`${base}/booking/ARC-4T9KMW`); } },
    { label: '/booking?ref=ARC-NOPE99 (no such booking)', setup: async () => { await tab.goto(`${base}/booking?ref=ARC-NOPE99`); } },
    {
      label: '/book (answers refused, 422)', outline: 'ax-book-problem',
      setup: async () => {
        desk.store.reset('seed');
        await tab.goto(`${base}/book`);
        await fillAndSubmit(tab, quiet, { slot: '12:30pm', item: 'Lamp or light', ...LAMP, email: 'sam@visitor' });
      },
    },
    {
      label: '/book (slot just taken, 409)', outline: 'ax-book-slot-taken',
      setup: async () => {
        desk.store.reset('seed');
        await tab.goto(`${base}/book?item=lamp`);
        book(seed, desk.store, { token: 'someone-else-0002', slot: '2027-01-16T11:00', itemType: 'clothing', details: 'Coat zip.', name: 'Kit Other', email: 'kit@visitor.example' });
        await fillAndSubmit(tab, quiet, { slot: '11:00am', ...LAMP });
      },
    },
    {
      label: '/book (could not save, 503)',
      setup: async () => {
        desk.store.reset('broken');
        await tab.goto(`${base}/book?item=lamp`);
        await fillAndSubmit(tab, quiet, { slot: '11:00am', ...LAMP });
      },
    },
  ];
  const outlines = { '/': 'ax-home', '/book': 'ax-book', '/what-we-fix/lamps': 'ax-lamps' };

  const pages = [];
  let axeVersion = '';
  for (const state of states) {
    const entry = { page: state.label, axe: {}, layout: {} };
    for (const [size, metrics, scheme] of [['desktop', DESKTOP, 'light'], ['phone', PHONE, 'light'], ['dark', DESKTOP, 'dark']]) {
      await tab.viewport(metrics);
      await tab.scheme(scheme);
      await state.setup();
      const result = await axe(tab);
      axeVersion = result.version;
      entry.axe[size] = { passes: result.passes, violations: result.violations, incomplete: result.incomplete };
    }
    await tab.scheme('light');
    // Reflow: 320 CSS pixels wide, the width WCAG 1.4.10 asks for.
    await tab.viewport({ width: 320, height: 640, deviceScaleFactor: 1, mobile: true });
    await state.setup();
    entry.layout = await tab.eval(LAYOUT);

    await tab.viewport(DESKTOP);
    const outlineName = state.outline || outlines[state.label];
    if (outlineName) {
      await state.setup();
      const outline = await axOutline(tab);
      writeFileSync(join(EVIDENCE, `${outlineName}.txt`),
        `Accessibility tree for ${state.label}\n` +
        `As exposed by the browser to assistive technology (Chrome DevTools Protocol, Accessibility.getFullAXTree).\n` +
        `This is what a screen reader is given, in reading order. It is not a recording of what one says.\n\n${outline}\n`);
      entry.outline = `docs/evidence/${outlineName}.txt`;
    }
    pages.push(entry);
    const bad = AXE_RUNS.reduce((n, run) => n + entry.axe[run].violations.length, 0);
    console.log(`    ${bad === 0 && !entry.layout.scrollsSideways && entry.layout.smallTargets.length === 0 ? '✓' : '✗'} ${state.label}`);
  }

  // Phone-width pictures of the journey.
  await tab.viewport(PHONE);
  desk.store.reset('seed');
  await tab.goto(`${base}/`);
  await tab.screenshot('11-phone-home');
  await tab.goto(`${base}/book?item=lamp`);
  await tab.screenshot('12-phone-book', { full: true });
  desk.store.reset('full');
  await tab.goto(`${base}/`);
  await tab.screenshot('13-phone-home-session-full');
  desk.store.reset('seed');
  await tab.goto(`${base}/booking/ARC-4T9KMW`);
  await tab.screenshot('14-phone-confirmation', { full: true });
  await tab.viewport(DESKTOP);
  await tab.goto(`${base}/book?item=lamp`);
  await tab.tabTo((f) => f.field === 'slot');
  await tab.screenshot('03-book-form-focus', { full: true });

  // The same pages as a visitor whose system asks for a dark scheme sees them.
  await tab.scheme('dark');
  await tab.goto(`${base}/`);
  await tab.screenshot('15-dark-home');
  await tab.goto(`${base}/book?item=lamp`);
  await tab.screenshot('16-dark-book', { full: true });
  await tab.goto(`${base}/booking/ARC-4T9KMW`);
  await tab.screenshot('17-dark-confirmation', { full: true });
  await tab.scheme('light');

  return { axeVersion, pages };
}

// ─── Report ─────────────────────────────────────────────────────────────

function markdown(report) {
  const out = [];
  out.push('# Browser checks', '');
  out.push('Generated by `bun run check:browser`. Do not edit by hand: run it again.', '');
  out.push(`- Run: ${report.ranAt}`);
  out.push(`- Browser: ${report.environment.browser} (headless, throwaway profile, driven over the DevTools protocol)`);
  out.push(`- System: ${report.environment.os}; Bun ${report.environment.bun}; axe-core ${report.environment.axe}`);
  out.push(`- Site: built from this project into a scratch directory, served by its own copy of the booking desk`);
  out.push('');
  out.push('What this is, and is not: every journey below was made with real key events only (Tab, Enter, Space, arrow keys, typing). ' +
    'Nothing was clicked, and no script moved focus or sent a form. It is not a screen reader test: see the accessibility-tree files for what a screen reader is given.', '');

  for (const mode of report.modes) {
    out.push(`## ${mode.title}`, '');
    out.push('| Journey | Result | Key presses |', '| --- | --- | --- |');
    for (const j of mode.journeys) out.push(`| ${j.name} | ${j.passed ? 'Passed' : '**Failed**'} | ${j.keyPresses} |`);
    out.push('');
  }

  out.push('## What each journey did (keyboard only, JavaScript on)', '');
  for (const j of report.modes[0].journeys) {
    out.push(`### ${j.name}`, '', `Task: ${j.task}`, '');
    for (const s of j.steps) {
      const mark = s.ok === undefined ? '-' : (s.ok ? '- ✓' : '- ✗');
      out.push(`${mark} ${s.what}${s.ok === false && s.detail ? ` — ${s.detail}` : ''}`);
    }
    out.push('');
  }

  out.push('## axe-core, reflow and target size', '');
  out.push('axe-core rules tagged WCAG 2.0/2.1/2.2 A and AA plus best practice, at 1280×900 and 390×844 in the light scheme, and at 1280×900 in the dark scheme. ' +
    'Each run waits for the page’s own motion to finish first. “Needs review” lists rules axe could not decide by itself, in any of the three runs. ' +
    'Reflow is checked at 320 CSS pixels wide; targets (menu links, buttons, fields, choice rows) must be at least 24×24.', '');
  out.push('| Page or state | axe violations (desktop / phone / dark) | axe “needs review” | Scrolls sideways at 320px | Targets under 24px |', '| --- | --- | --- | --- | --- |');
  for (const p of report.machine.pages) {
    const review = [...new Set(AXE_RUNS.flatMap(run => p.axe[run].incomplete).map(i => i.id))];
    out.push(`| ${p.page} | ${AXE_RUNS.map(run => p.axe[run].violations.length).join(' / ')} | ${review.length ? review.join(', ') : 'none'} | ${p.layout.scrollsSideways ? '**yes**' : 'no'} | ${p.layout.smallTargets.length ? p.layout.smallTargets.join('; ') : 'none'} |`);
  }
  out.push('');
  const violations = report.machine.pages.flatMap(p => AXE_RUNS.flatMap(run => p.axe[run].violations).map(v => `- ${p.page}: ${v.id} (${v.impact}) — ${v.help}: ${v.nodes.join(', ')}`));
  if (violations.length) out.push('### Violations', '', ...new Set(violations), '');

  out.push('## Accessibility tree', '');
  out.push('Reading-order outlines of what the browser exposes to assistive technology:', '');
  for (const p of report.machine.pages.filter(x => x.outline)) out.push(`- ${p.page}: [${p.outline.split('/').pop()}](${p.outline.split('/').pop()})`);
  out.push('');
  return out.join('\n');
}

// ─── Run ────────────────────────────────────────────────────────────────

async function main() {
  mkdirSync(EVIDENCE, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });

  const scratch = mkdtempSync(join(tmpdir(), 'cafe-checks-'));
  const dist = join(scratch, 'dist');
  await build({ projectRoot: ROOT, outDir: dist, quiet: true });
  const desk = createDesk({ dist, bookingsFile: join(scratch, 'bookings.json') });
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: desk.fetch });
  const base = `http://127.0.0.1:${server.port}`;

  let browser;
  let failed = false;
  try {
    browser = await launchBrowser();
    console.log(`\n▸ Browser checks — ${browser.product}\n`);
    const tab = await openTab(browser.cdp);

    console.log('  Keyboard only');
    const keyboard = await runJourneys(tab, desk, base, 'keyboard');

    console.log('\n  Keyboard only, JavaScript switched off');
    await tab.send('Emulation.setScriptExecutionDisabled', { value: true });
    const noScript = await runJourneys(tab, desk, base, 'no-script');
    await tab.send('Emulation.setScriptExecutionDisabled', { value: false });

    console.log('\n  axe-core, reflow, target size, accessibility tree');
    const machine = await runMachineChecks(tab, desk, base);

    const report = {
      ranAt: new Date().toISOString(),
      environment: {
        browser: browser.product,
        os: `${process.platform} ${release()}`,
        bun: Bun.version,
        axe: machine.axeVersion,
      },
      modes: [
        { title: 'Keyboard only', javascript: true, journeys: keyboard },
        { title: 'Keyboard only, JavaScript switched off', javascript: false, journeys: noScript },
      ],
      machine,
    };
    writeFileSync(join(EVIDENCE, 'browser-checks.json'), JSON.stringify(report, null, 2) + '\n');
    writeFileSync(join(EVIDENCE, 'browser-checks.md'), markdown(report));

    const journeysFailed = [...keyboard, ...noScript].filter(j => !j.passed).length;
    const violations = machine.pages.reduce((n, p) => n + AXE_RUNS.reduce((m, run) => m + p.axe[run].violations.length, 0), 0);
    const layout = machine.pages.filter(p => p.layout.scrollsSideways || p.layout.smallTargets.length > 0).length;
    failed = journeysFailed > 0 || violations > 0 || layout > 0;

    console.log(`\n  ${keyboard.length + noScript.length - journeysFailed} of ${keyboard.length + noScript.length} journeys passed; ` +
      `${violations} axe violation(s) across ${machine.pages.length} pages and states; ${layout} layout problem(s).`);
    console.log('  Written: docs/evidence/browser-checks.md, docs/evidence/ax-*.txt, docs/screenshots/*.png\n');
  } finally {
    if (browser) await browser.close();
    server.stop(true);
    rmSync(scratch, { recursive: true, force: true });
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`\n  ✗ ${err.message}\n`);
  process.exit(1);
});
