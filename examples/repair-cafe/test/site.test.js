/**
 * The café site, built the way a visitor's copy is built: through One Front
 * Door's public entry point, from this project's own content and config,
 * with the habitability gate on.
 *
 * It builds into a scratch directory, so running the tests never disturbs
 * the dist/ that a running booking desk is serving.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { build } from '../lib/framework.js';
import seed from '../data/seed.json';
import { checkSite } from '../scripts/check-site.js';

const PROJECT = resolve(import.meta.dir, '..');
let out;
let result;

beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'cafe-site-'));
  result = await build({ projectRoot: PROJECT, outDir: out, quiet: true });
});

afterAll(() => rmSync(out, { recursive: true, force: true }));

const page = (slug) => readFileSync(join(out, slug, 'index.html'), 'utf-8');

describe('the café builds as an ordinary One Front Door site', () => {
  test('every page passes the gate and is written', () => {
    expect(result.written).toBe(13);
    expect(result.brokenLinks).toEqual([]);
    for (const file of ['index.html', 'book/index.html', 'what-we-fix/lamps/index.html', '404.html',
      'llms.txt', 'sitemap.xml', 'habitability.json', 'style.css']) {
      expect(existsSync(join(out, file))).toBe(true);
    }
  });

  test('the gate was on: every page scored, none failing', () => {
    const report = JSON.parse(readFileSync(join(out, 'habitability.json'), 'utf-8'));
    expect(report.pages.length).toBe(13);
    for (const p of report.pages) {
      expect(p.checks.filter(c => !c.pass && c.severity === 'error')).toEqual([]);
    }
    // The report is published with the site: it names sources by project path.
    expect(report.pages.find(p => p.slug === '/what-we-fix/lamps').file).toBe('src/pages/what-we-fix/lamps.md');
    const book = report.pages.find(p => p.slug === '/book');
    expect(book.checks.find(c => c.name === 'form-labels').message).toBe('Every form control has a label.');
  });

  test('the next session comes from the seed, on every page that mentions it', () => {
    for (const slug of ['', 'sessions', 'book', 'visit', 'what-we-fix/lamps', 'sessions/without-booking']) {
      expect(page(slug)).toContain('Saturday 16 January 2027');
    }
    expect(page('')).toContain(`${seed.venue.name}, ${seed.venue.street}, ${seed.venue.town}`);
    expect(page('')).toContain('2 of 6 bookable slots left');
  });

  test('the door time is the same wherever a visitor might look for it', () => {
    // Testers looked on Sessions, Find us and the walk-in page; all three read the seed.
    for (const slug of ['sessions', 'visit', 'sessions/without-booking']) {
      expect(page(slug)).toContain('doors open at 9:45am');
    }
  });

  test('a deep page says where it is: breadcrumb, section marked in the menu', () => {
    const lamps = page('what-we-fix/lamps');
    expect(lamps).toContain('<li aria-current="page">Lamps and lighting</li>');
    expect(lamps).toContain('<a href="/what-we-fix" aria-current="true">What we fix</a>');
    // ...and the menu stays short: deep pages are not all listed in it.
    expect(lamps).not.toContain('<li><a href="/what-we-fix/lamps"');
  });

  test('the built form says bookings are off, and cannot be sent', () => {
    const book = page('book');
    expect(book).toContain('Bookings are switched off on this copy of the site.');
    expect(book).toMatch(/<button type="submit"[^>]* disabled>/);
    // Slots already taken in the seed can't be chosen.
    expect(book).toMatch(/id="slot-2027-01-16-1000" value="2027-01-16T10:00" disabled>/);
    expect(book).toMatch(/id="slot-2027-01-16-1100" value="2027-01-16T11:00" >/);
  });

  test('no page carries a script that runs', () => {
    for (const slug of ['', 'sessions', 'book', 'booking', 'what-we-fix/lamps']) {
      const scripts = [...page(slug).matchAll(/<script\b([^>]*)>/g)].map(m => m[1]);
      expect(scripts.every(attrs => attrs.includes('application/ld+json'))).toBe(true);
    }
  });

  test('pages, menu, llms.txt, sitemap and JSON-LD agree with each other', () => {
    const report = checkSite(out, seed);
    expect(report.problems).toEqual([]);
    expect(report.checked.pages).toBe(13);
  });
});

describe('the design ships with the site and asks nothing of anyone else', () => {
  // The desk's content security policy is default-src 'self': a typeface or a
  // picture from anywhere else, or tucked into a data: address, would not load.
  test('every file the stylesheet points at is in the build', () => {
    const css = readFileSync(join(out, 'style.css'), 'utf-8');
    const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map(m => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url.startsWith('/')).toBe(true);
      expect(url.startsWith('//')).toBe(false);
      expect(existsSync(join(out, url))).toBe(true);
    }
    expect(css).not.toContain('@import');
  });

  test('each typeface comes with its licence', () => {
    const css = readFileSync(join(out, 'style.css'), 'utf-8');
    const fonts = [...css.matchAll(/url\("(\/fonts\/[^"]+\.woff2)"\)/g)].map(m => m[1]);
    expect(fonts.length).toBe(3);
    for (const family of ['Fraunces', 'Figtree', 'Atkinson-Hyperlegible-Mono']) {
      expect(readFileSync(join(out, 'fonts', `LICENSE-${family}.txt`), 'utf-8')).toContain('SIL Open Font License');
    }
  });

  test('pages load the stylesheet and preload only fonts that exist; no script, no inline style', () => {
    for (const slug of ['', 'book', 'what-we-fix/lamps', 'about']) {
      const html = page(slug);
      expect(html).toContain('<link rel="stylesheet" href="/style.css">');
      for (const [, href] of html.matchAll(/<link rel="preload" href="([^"]+)"/g)) {
        expect(existsSync(join(out, href))).toBe(true);
      }
      // The one script element is the framework's JSON-LD: data, never run.
      expect(html.replace(/<script type="application\/ld\+json">/g, '')).not.toMatch(/<script/i);
      expect(html).not.toMatch(/\sstyle="/i);
    }
  });
});
