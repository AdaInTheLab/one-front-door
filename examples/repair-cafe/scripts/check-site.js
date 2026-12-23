#!/usr/bin/env bun
/**
 * Check that the built café agrees with itself.
 *
 * The same facts leave the build in several shapes: pages for people,
 * llms.txt and sitemap.xml for machines, JSON-LD for search engines,
 * habitability.json for the record. This reads them all back and makes
 * sure they say the same thing as each other and as data/seed.json:
 *
 *   - every internal link and fragment leads somewhere
 *   - every page is in llms.txt and sitemap.xml (and the 404 page is not)
 *   - the names in llms.txt are the names in the menu and the breadcrumbs
 *   - the session dates and the address in the JSON-LD are the ones on
 *     the page, and the ones in the seed
 *   - every page passed the habitability audit
 *
 *   bun run check            checks ./dist
 *   bun run check path/to/dist
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, relative, resolve, sep } from 'path';
import { dateLong } from '../lib/cafe.js';

const decode = (text) => text
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

const textOf = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function readPages(dist) {
  const pages = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === 'index.html') {
        const rel = relative(dist, dir).split(sep).join('/');
        pages.push({ slug: rel ? `/${rel}` : '/', html: readFileSync(path, 'utf-8') });
      }
    }
  };
  walk(dist);
  return pages;
}

export function checkSite(distDir, seed) {
  const dist = resolve(distDir);
  const problems = [];
  const problem = (where, what) => problems.push(`${where}: ${what}`);

  const pages = readPages(dist);
  const bySlug = new Map(pages.map(p => [p.slug, p]));
  const notFound = join(dist, '404.html');
  const everyHtml = existsSync(notFound)
    ? [...pages, { slug: '/404', html: readFileSync(notFound, 'utf-8') }]
    : pages;

  // ── Links and fragments ────────────────────────────────────────────
  let links = 0;
  for (const page of everyHtml) {
    const ids = new Set([...page.html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
    const seen = new Set();
    for (const id of [...page.html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])) {
      if (seen.has(id)) problem(page.slug, `the id "${id}" is used twice`);
      seen.add(id);
    }
    for (const [, raw] of page.html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)) {
      const href = decode(raw);
      if (/^(mailto:|tel:|https?:)/.test(href)) continue;
      links++;
      const [pathAndQuery, fragment] = href.split('#');
      const path = pathAndQuery.split('?')[0];
      if (path === '') {
        if (fragment && !ids.has(fragment)) problem(page.slug, `links to #${fragment}, which is not on the page`);
        continue;
      }
      const target = bySlug.get(path.length > 1 ? path.replace(/\/$/, '') : path);
      if (!target) {
        if (!existsSync(join(dist, path))) problem(page.slug, `links to ${path}, which was not built`);
        continue;
      }
      if (fragment && !new RegExp(`\\sid="${fragment}"`).test(target.html)) {
        problem(page.slug, `links to ${path}#${fragment}, but ${path} has nothing with that id`);
      }
    }
    for (const [, attr, refs] of page.html.matchAll(/\s(aria-describedby|aria-labelledby|for)="([^"]+)"/g)) {
      for (const ref of refs.split(/\s+/)) {
        if (!ids.has(ref)) problem(page.slug, `${attr}="${ref}" points at an id that is not on the page`);
      }
    }
  }

  // ── llms.txt and sitemap.xml list the pages a visitor can reach ────
  const llms = readFileSync(join(dist, 'llms.txt'), 'utf-8');
  const sitemap = readFileSync(join(dist, 'sitemap.xml'), 'utf-8');
  const llmsEntries = new Map(
    [...llms.matchAll(/^\s*- (\/\S*) — ([^.]+?)\. /gm)].map(m => [m[1], m[2]]));
  const sitemapPaths = new Set(
    [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname.replace(/(.)\/$/, '$1')));

  for (const page of pages) {
    if (!llmsEntries.has(page.slug)) problem('llms.txt', `${page.slug} is missing`);
    if (!sitemapPaths.has(page.slug)) problem('sitemap.xml', `${page.slug} is missing`);
  }
  for (const slug of llmsEntries.keys()) {
    if (!bySlug.has(slug)) problem('llms.txt', `lists ${slug}, which was not built`);
  }
  for (const slug of sitemapPaths) {
    if (!bySlug.has(slug)) problem('sitemap.xml', `lists ${slug}, which was not built`);
  }
  if (llmsEntries.has('/404') || sitemapPaths.has('/404')) problem('wayfinding', 'the not-found page is listed');

  // ── The names machines are given are the names visitors see ────────
  const home = bySlug.get('/');
  const menu = new Map(
    [...(home.html.match(/<nav aria-label="Main">[\s\S]*?<\/nav>/) || [''])[0]
      .matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(m => [m[1], decode(m[2])]));
  for (const [slug, label] of menu) {
    if (llmsEntries.get(slug) !== label) {
      problem('llms.txt', `calls ${slug} "${llmsEntries.get(slug)}", but the menu calls it "${label}"`);
    }
  }
  for (const page of pages) {
    const crumb = page.html.match(/<nav class="breadcrumbs"[\s\S]*?<li aria-current="page">([^<]+)<\/li>/);
    if (crumb && llmsEntries.get(page.slug) !== decode(crumb[1])) {
      problem('llms.txt', `calls ${page.slug} "${llmsEntries.get(page.slug)}", but its breadcrumb says "${decode(crumb[1])}"`);
    }
    const h1 = page.html.match(/<h1>([\s\S]*?)<\/h1>/);
    const title = page.html.match(/<title>([\s\S]*?)<\/title>/);
    if (!h1 || !title || !decode(title[1]).startsWith(textOf(h1[1]))) {
      problem(page.slug, 'the page title does not start with its main heading');
    }
  }

  // ── Structured data says what the page says, and what the seed says ─
  const jsonld = (slug) => {
    const m = bySlug.get(slug).html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    try { return JSON.parse(m[1]); } catch { problem(slug, 'its JSON-LD does not parse'); return {}; }
  };
  const address = `${seed.venue.street}, ${seed.venue.town}`;
  const checkEvent = (slug, event, session) => {
    const visible = textOf(bySlug.get(slug).html);
    if (!event || event['@type'] !== 'Event') return problem(slug, 'has no Event in its JSON-LD');
    if (!event.startDate.startsWith(`${session.id}T${session.start}`)) {
      problem(slug, `JSON-LD startDate is ${event.startDate}, but the seed says ${session.id} ${session.start}`);
    }
    if (!event.endDate.startsWith(`${session.id}T${session.end}`)) {
      problem(slug, `JSON-LD endDate is ${event.endDate}, but the seed says ${session.id} ${session.end}`);
    }
    if (!visible.includes(dateLong(session.id))) {
      problem(slug, `JSON-LD has a session on ${session.id}, but the page never says "${dateLong(session.id)}"`);
    }
    const place = event.location || {};
    if (place.name !== seed.venue.name || place.address?.streetAddress !== seed.venue.street) {
      problem(slug, 'the JSON-LD location is not the venue in the seed');
    }
    if (!visible.includes(seed.venue.name) || !visible.includes(address)) {
      problem(slug, 'the JSON-LD names a venue the page does not show in full');
    }
  };
  checkEvent('/', jsonld('/').mainEntity, seed.sessions[0]);
  const listed = jsonld('/sessions').mainEntity?.itemListElement || [];
  if (listed.length !== seed.sessions.length) {
    problem('/sessions', `JSON-LD lists ${listed.length} session(s); the seed has ${seed.sessions.length}`);
  }
  seed.sessions.forEach((session, i) => checkEvent('/sessions', listed[i]?.item, session));

  const place = jsonld('/visit').mainEntity || {};
  const visit = textOf(bySlug.get('/visit').html);
  if (place.name !== seed.venue.name || !visit.includes(seed.venue.name) || !visit.includes(seed.venue.street)) {
    problem('/visit', 'the venue in the JSON-LD and the venue on the page differ');
  }
  for (const page of pages) {
    const data = jsonld(page.slug);
    if (data.url && new URL(data.url).pathname.replace(/(.)\/$/, '$1') !== page.slug) {
      problem(page.slug, `its JSON-LD url is ${data.url}`);
    }
  }

  // ── Every page passed the audit ────────────────────────────────────
  const report = JSON.parse(readFileSync(join(dist, 'habitability.json'), 'utf-8'));
  for (const page of pages) {
    const entry = report.pages.find(p => p.slug === page.slug);
    if (!entry) problem('habitability.json', `${page.slug} is missing`);
    else if (entry.checks.some(c => !c.pass && c.severity === 'error')) {
      problem('habitability.json', `${page.slug} has a failing check`);
    }
  }

  return { problems, checked: { pages: everyHtml.length, links, sessions: seed.sessions.length } };
}

if (import.meta.main) {
  const dist = process.argv[2] || join(import.meta.dir, '..', 'dist');
  if (!existsSync(join(dist, 'index.html'))) {
    console.error(`\n  ✗ There is no built site at ${dist}. Run \`bun run build\` first.\n`);
    process.exit(1);
  }
  const { default: seed } = await import('../data/seed.json');
  const { problems, checked } = checkSite(dist, seed);
  console.log(`\n▸ Checked ${checked.pages} pages, ${checked.links} internal links, ${checked.sessions} sessions.`);
  if (problems.length > 0) {
    console.error(`\n  ✗ ${problems.length} thing(s) disagree:\n`);
    for (const line of problems) console.error(`    ${line}`);
    console.error('');
    process.exit(1);
  }
  console.log('  ✓ Links lead somewhere; llms.txt, sitemap.xml, JSON-LD and the pages agree with the seed.\n');
}
