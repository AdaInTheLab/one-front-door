/**
 * One Front Door — Build Script
 *
 * The pipeline:
 *   1. Load config, rooms, and layout
 *   2. Discover and process all pages
 *   3. Generate aggregate pages and feeds
 *   4. Render every page and run the semantic audit on it — in memory
 *   5. Only then write output to dist/
 *   6. Generate wayfinding (llms.txt, sitemap, RSS) and the habitability report
 *   7. Remove pages a previous build wrote that this one didn't
 *
 * If any site page fails validation or audit, the build stops before a
 * single file is written — and it reports every failure it found, not just
 * the first. Notebook entries that fail are skipped and reported; the rest
 * of the notebook still builds.
 *
 * Usage:
 *   bun run build                 # from the project root
 *
 * Or from code:
 *   import { build } from './build.js';
 *   await build({ projectRoot, quiet: true });
 */

import {
  readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, rmSync, rmdirSync
} from 'fs';
import { join, dirname, resolve, relative, sep } from 'path';
import { pathToFileURL } from 'url';
import matter from 'gray-matter';
import { loadRooms } from './rooms.js';
import { processPage, applyLayout, renderMarkdown } from './pipeline.js';
import { auditHTML } from './audit.js';
import { generateLlmsTxt, generateJsonLd, generateSitemap, generateRssFeed } from './wayfinding.js';
import { generateAggregatePages, FEEDS, renderEntryFilingFooter } from './aggregates.js';
import { slugify } from './util.js';

/**
 * Thrown when the build is blocked by something the author needs to fix:
 * invalid frontmatter, a failed audit, a missing layout. The message is
 * already formatted for the terminal.
 */
export class BuildError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BuildError';
  }
}

// Where OFD itself lives. Supplies the default layout and the built-in
// rooms; a project can add its own of either (see resolveLayout/loadAllRooms).
const FRAMEWORK_ROOT = resolve(import.meta.dir, '../..');

/**
 * Load voice profile files from a directory.
 *
 * Each file is a markdown document with frontmatter declaring voice
 * metadata (voice, role, lede, portrait, pinned) and a body of prose
 * in the voice's own words. Returns a Map keyed by voice slug.
 *
 * Voice slug is derived from the `voice` frontmatter value (e.g. "Miso"
 * → "miso"), matching the slugs aggregates.js gives authors.
 */
function loadVoiceProfiles(dir) {
  const profiles = new Map();
  if (!dir || !existsSync(dir)) return profiles;

  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return profiles;
  }

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    if (entry.name.startsWith('_')) continue;

    const raw = readFileSync(join(dir, entry.name), 'utf-8');
    const { data, content } = matter(raw);

    if (!data.voice) continue; // profile files must declare their voice

    const slug = slugify(data.voice_slug || data.voice);
    if (!slug) continue;
    const bodyHtml = content.trim().length > 0 ? renderMarkdown(content) : '';

    profiles.set(slug, { ...data, bodyHtml });
  }

  return profiles;
}

/**
 * Recursively find all .md files in a content directory, in a stable
 * (sorted) order.
 *
 * Files whose basename starts with "_" are excluded by convention —
 * they're treated as drafts, test artifacts, or private scratch pads.
 * Directories prefixed with "_" are also skipped entirely.
 */
function discoverPages(dir) {
  const results = [];

  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (entry.name.startsWith('_')) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...discoverPages(fullPath));
    } else if (entry.name.endsWith('.md')) {
      results.push(fullPath);
    }
  }

  return results;
}

/**
 * Framework rooms first, then the project's own src/rooms/ layered on top
 * (a project room replaces a built-in room of the same name).
 */
function loadAllRooms(projectRoot) {
  const frameworkDir = join(FRAMEWORK_ROOT, 'src', 'rooms');
  const projectDir = join(projectRoot, 'src', 'rooms');
  try {
    const rooms = loadRooms(frameworkDir);
    if (resolve(projectDir) !== resolve(frameworkDir)) loadRooms(projectDir, rooms);
    return rooms;
  } catch (err) {
    throw new BuildError(`\n  ✗ ${err.message}\n`);
  }
}

/**
 * The project's own src/layouts/default.html if it has one, otherwise the
 * framework's.
 */
function resolveLayout(projectRoot) {
  const candidates = [
    join(projectRoot, 'src', 'layouts', 'default.html'),
    join(FRAMEWORK_ROOT, 'src', 'layouts', 'default.html'),
  ];
  const layoutPath = candidates.find(p => existsSync(p));
  if (!layoutPath) {
    throw new BuildError(`\n  ✗ No layout found at ${candidates[0]}\n`);
  }
  return layoutPath;
}

/**
 * Turn an error thrown while processing a page into report lines, one per
 * problem. Schema errors arrive as a banner followed by "✗ [file] ..."
 * lines — only those lines are kept. Anything else (a missing room,
 * malformed YAML) gets the file path attached here.
 */
function describePageError(err, filePath) {
  const message = err && err.message ? err.message : String(err);
  const details = message.split('\n').map(l => l.trim()).filter(l => l.startsWith('✗'));
  return details.length > 0 ? details : [`✗ [${filePath}] ${message.trim()}`];
}

function formatFailedChecks(checks, indent) {
  return checks
    .filter(c => !c.pass)
    .map(c => `${indent}${c.severity === 'error' ? '✗' : '⚠'} ${c.name}: ${c.message}`);
}

/**
 * Where a page lands, relative to dist/, with forward slashes.
 */
function outputPathFor(slug) {
  return slug === '/' ? 'index.html' : `${slug.replace(/^\/+/, '')}/index.html`;
}

/**
 * Delete files a previous build generated that this build did not, so a
 * page that was removed, renamed, or has stopped passing the audit doesn't
 * linger in dist/ and ship anyway. Only paths recorded in the previous
 * habitability.json are touched; anything else in dist/ is left alone.
 */
function pruneStaleOutput(dist, previous, current) {
  const removed = [];
  for (const rel of previous) {
    if (current.has(rel)) continue;
    const full = resolve(dist, rel);
    if (!full.startsWith(dist + sep) || !existsSync(full)) continue;
    rmSync(full, { force: true });
    removed.push(rel);

    // Tidy up directories the removal left empty.
    let dir = dirname(full);
    while (dir.startsWith(dist + sep)) {
      try {
        rmdirSync(dir); // fails (and stops the walk) unless empty
      } catch {
        break;
      }
      dir = dirname(dir);
    }
  }
  return removed;
}

function readPreviousOutputs(dist) {
  try {
    const report = JSON.parse(readFileSync(join(dist, 'habitability.json'), 'utf-8'));
    const outputs = (report.pages || []).map(p => p.output).filter(Boolean);
    return [...outputs, ...(Array.isArray(report.artifacts) ? report.artifacts : [])];
  } catch {
    return [];
  }
}

/**
 * Build a project.
 *
 * @param {object} [options]
 * @param {string} [options.projectRoot] - the project to build (default: cwd).
 *   Owns config, content, public assets, and the dist/ output.
 * @param {boolean} [options.quiet] - suppress progress output
 * @returns {Promise<object>} { dist, written, skipped, drafts, elapsed, watchPaths }
 * @throws {BuildError} when the build is blocked
 */
export async function build(options = {}) {
  const startTime = Date.now();
  const projectRoot = resolve(options.projectRoot || process.cwd());
  const log = options.quiet ? () => {} : (line = '') => console.log(line);

  const DIST = join(projectRoot, 'dist');
  const PAGES_DIR = join(projectRoot, 'src', 'pages');
  const PUBLIC_DIR = join(projectRoot, 'public');
  const CONFIG_PATH = join(projectRoot, 'ofd.config.js');

  log('\n▸ One Front Door — Building...\n');

  // Step 1: Load config
  let config = {};
  if (existsSync(CONFIG_PATH)) {
    let mod;
    try {
      mod = await import(pathToFileURL(CONFIG_PATH).href);
    } catch (err) {
      throw new BuildError(`\n  ✗ Could not load ${CONFIG_PATH}:\n    ${err.message}\n`);
    }
    config = mod.default || mod;
  }

  const siteConfig = {
    siteName: 'Site',
    siteDescription: '',
    siteUrl: 'https://example.com',
    members: [],
    contact: [],
    ...config,
  };
  // URLs are built as `${siteUrl}${slug}` — a trailing slash would double up.
  siteConfig.siteUrl = String(siteConfig.siteUrl || '').replace(/\/+$/, '');

  // Step 2: Load rooms and layout
  const rooms = loadAllRooms(projectRoot);
  if (rooms.size > 0) {
    log(`  Loaded ${rooms.size} room(s): ${[...rooms.keys()].join(', ')}`);
  }
  const layoutPath = resolveLayout(projectRoot);
  const layoutHtml = readFileSync(layoutPath, 'utf-8');

  // Step 3: Resolve content roots.
  //
  // Legacy (OFD v0.1) behavior: single site-mode root at src/pages.
  // New (v0.2) behavior: config.contentRoots is an array of
  //   { path, mode, outputPrefix?, locale? }
  // with `mode: 'site' | 'notebook'`.
  const contentRoots = Array.isArray(config.contentRoots) && config.contentRoots.length > 0
    ? config.contentRoots.map(r => ({
        // Content root paths are resolved relative to the consumer's project
        // root, so `../some-content-repo` works from a sibling project.
        path: resolve(projectRoot, r.path),
        mode: r.mode || 'site',
        outputPrefix: r.outputPrefix,
        locale: r.locale,
        label: r.label || r.path,
      }))
    : [{ path: PAGES_DIR, mode: 'site', label: 'src/pages' }];

  // Step 4: Discover and process pages across all roots.
  //
  // Errors are accumulated so the whole gap-landscape is visible in one
  // run rather than one failure at a time. Site-mode errors are fatal
  // (site content is authored here and should be correct); notebook-mode
  // errors skip the entry and are reported at the end.
  let pages = [];
  const siteErrors = [];
  const notebookErrors = [];
  const bySlug = new Map();
  let drafts = 0;

  for (const root of contentRoots) {
    const pageFiles = discoverPages(root.path);
    log(`  Found ${pageFiles.length} page(s) in ${root.label} [${root.mode}]`);

    for (const filePath of pageFiles) {
      const fail = (lines) => {
        (root.mode === 'notebook' ? notebookErrors : siteErrors).push({ filePath, lines });
      };

      let page;
      try {
        page = processPage(filePath, rooms, root.path, {
          mode: root.mode,
          outputPrefix: root.outputPrefix,
          locale: root.locale,
        });
      } catch (err) {
        fail(describePageError(err, filePath));
        continue;
      }

      if (page === null) {
        drafts++;
        continue;
      }

      // Two files can't share a URL — the second would silently overwrite
      // the first in dist/.
      const claimed = bySlug.get(page.slug);
      if (claimed) {
        fail([`✗ [${filePath}] resolves to ${page.slug}, which ${claimed.filePath} already claims — two rooms can't share an address.`]);
        continue;
      }
      bySlug.set(page.slug, page);
      pages.push(page);
    }
  }

  if (drafts > 0) {
    log(`  Skipped ${drafts} draft(s)`);
  }

  if (siteErrors.length > 0) {
    throw new BuildError(
      `\nHabitability failure — ${siteErrors.length} page(s) cannot be built:\n\n` +
      siteErrors.flatMap(e => e.lines).map(l => `  ${l}`).join('\n') +
      '\n\n  Build blocked. Nothing was written.\n'
    );
  }

  if (pages.length === 0 && notebookErrors.length === 0) {
    throw new BuildError(
      `\n  ✗ No pages found in ${contentRoots.map(r => r.label).join(', ')}.\n` +
      '    A building needs at least one room — add a .md file with frontmatter.\n'
    );
  }

  if (notebookErrors.length > 0) {
    log(`\n  ⚠ ${notebookErrors.length} notebook entry/entries failed schema validation:`);
    for (const line of notebookErrors.flatMap(e => e.lines)) {
      log(`    ${line}`);
    }
    log('');
  }

  // Step 5: Load voice profiles (optional). Each profile supplies
  // per-voice header content — lede, portrait, pinned piece, and the
  // voice's own intro prose — for their /voices/[name] page.
  const voicesPath = typeof config.voicesPath === 'string'
    ? resolve(projectRoot, config.voicesPath)
    : null;
  const voiceProfiles = loadVoiceProfiles(voicesPath);
  if (voiceProfiles.size > 0) {
    log(`  Loaded ${voiceProfiles.size} voice profile(s)`);
  }

  // Step 6: Append the filing footer (By [Voice] + Filed in [Burrows])
  // to every notebook entry so each page ends with clear wayfinding back
  // to the aggregators. External-canonical pointers skip this — their
  // pointer card already carries its own context.
  const burrowConfig = Array.isArray(siteConfig.burrows) ? siteConfig.burrows : [];
  for (const page of pages) {
    if (page.mode !== 'notebook') continue;
    if (page.frontmatter && page.frontmatter.external_canonical === true) continue;
    const footer = renderEntryFilingFooter(page.frontmatter, burrowConfig);
    if (footer) page.bodyHtml = page.bodyHtml + '\n\n' + footer;
  }

  // Site-level layout slots, shared by every page.
  const hasFeed = pages.some(p => p.mode === 'notebook');
  const site = {
    siteName: siteConfig.siteName,
    footer: siteConfig.footer,
    customHead: siteConfig.customHead,
    hasFeed,
  };
  const render = (page, navItems) =>
    applyLayout(page, layoutHtml, navItems, generateJsonLd(page, siteConfig), site);

  const auditResults = [];
  const notebookAuditFailures = [];
  const recordNotebookFailure = (page, audit) => {
    auditResults.push({ ...audit, slug: page.slug, output: null });
    notebookAuditFailures.push({
      filePath: page.filePath,
      slug: page.slug,
      checks: audit.checks.filter(c => !c.pass),
    });
  };

  // Step 7: Audit notebook entries before anything is derived from them.
  // An entry that fails is not written — so it must not be linked from a
  // voice page, a tag page, a feed, llms.txt, or the sitemap either. A
  // listing that points at a room that was never built is a broken door.
  pages = pages.filter(page => {
    if (page.mode !== 'notebook') return true;
    const audit = auditHTML(render(page, []), page.frontmatter, page.filePath);
    if (audit.pass) return true;
    recordNotebookFailure(page, audit);
    return false;
  });

  // Step 8: Generate aggregate pages (voices + tags + burrows) from notebook
  // entries. These are synthetic site-shaped pages that go through the same
  // layout and audit path as hand-authored content. Voice profiles customize
  // the per-voice page output; voices with profiles but no entries still get
  // a page.
  const aggregatePages = generateAggregatePages(pages, voiceProfiles, {
    burrows: burrowConfig,
  });
  if (aggregatePages.length > 0) {
    const label = burrowConfig.length > 0 ? 'voices, tags, burrows' : 'voices, tags';
    log(`  Generated ${aggregatePages.length} aggregate page(s) (${label})`);

    const clashes = aggregatePages.filter(p => bySlug.has(p.slug));
    if (clashes.length > 0) {
      throw new BuildError(
        '\nHabitability failure — generated pages collide with authored ones:\n\n' +
        clashes.map(p =>
          `  ✗ [${bySlug.get(p.slug).filePath}] resolves to ${p.slug}, which the build generates itself — two rooms can't share an address.`
        ).join('\n') +
        '\n\n  Build blocked. Nothing was written.\n'
      );
    }
    pages.push(...aggregatePages);
  }

  // Step 9: Substitute ::feed[name] placeholders (inserted by pipeline as
  // <!--OFD-FEED:name--> comments) with rendered HTML. Feeds need the full
  // page list, which is only complete after aggregation.
  const feedPlaceholderRegex = /<!--OFD-FEED:([a-zA-Z0-9_-]+)-->/g;
  const unknownFeeds = new Set();
  for (const page of pages) {
    if (!page.bodyHtml || !page.bodyHtml.includes('<!--OFD-FEED:')) continue;
    page.bodyHtml = page.bodyHtml.replace(feedPlaceholderRegex, (_, name) => {
      const renderer = Object.hasOwn(FEEDS, name) ? FEEDS[name] : null;
      if (!renderer) {
        unknownFeeds.add(name);
        return `<!-- unknown feed: ${name} -->`;
      }
      return renderer(pages);
    });
  }
  if (unknownFeeds.size > 0) {
    log(`  ⚠ Unknown feed(s) referenced: ${[...unknownFeeds].join(', ')}`);
  }

  // Step 10: Build nav items. Notebook entries do not declare nav — their
  // aggregators (voices/burrows/tags) supply navigation for them.
  const navItems = pages
    .filter(p => p.mode !== 'notebook' && p.frontmatter.nav)
    .sort((a, b) => (a.frontmatter.nav.order ?? 999) - (b.frontmatter.nav.order ?? 999))
    .map(p => ({
      slug: p.slug,
      label: p.frontmatter.nav.label,
      order: p.frontmatter.nav.order
    }));

  // Step 11: Render each page with the layout and audit it — in memory.
  // Site-mode audit failures are fatal, and all of them are collected
  // before the build stops. Notebook-mode failures skip the entry.
  const rendered = [];
  const siteAuditFailures = [];

  for (const page of pages) {
    const html = render(page, navItems);
    const audit = auditHTML(html, page.frontmatter, page.filePath);

    if (!audit.pass) {
      if (page.mode === 'notebook') {
        recordNotebookFailure(page, audit);
      } else {
        siteAuditFailures.push({ page, audit });
      }
      continue;
    }

    const output = outputPathFor(page.slug);
    auditResults.push({ ...audit, slug: page.slug, output });
    rendered.push({ page, html, output });
  }

  if (siteAuditFailures.length > 0) {
    const blocks = siteAuditFailures.map(({ page, audit }) =>
      [`  ✗ Habitability audit failed for ${page.filePath}`, ...formatFailedChecks(audit.checks, '    ')].join('\n')
    );
    throw new BuildError(
      `\n${blocks.join('\n\n')}\n\n  Build blocked. Fix habitability errors. Nothing was written.\n`
    );
  }

  // Step 12: Everything that will ship has passed. Write it.
  const previousOutputs = readPreviousOutputs(DIST);
  mkdirSync(DIST, { recursive: true });

  for (const { page, html, output } of rendered) {
    const outPath = join(DIST, output);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, html, 'utf-8');
    log(`  ✓ ${page.slug} → .${sep}${relative(projectRoot, outPath)}`);
  }

  if (notebookAuditFailures.length > 0) {
    log(`\n  ⚠ ${notebookAuditFailures.length} notebook entry/entries failed habitability audit:`);
    for (const fail of notebookAuditFailures) {
      log(`    ${fail.slug}  (${fail.filePath})`);
      for (const line of formatFailedChecks(fail.checks, '      ')) log(line);
    }
    log('');
  }

  // Step 13: Generate wayfinding artifacts — from the pages that were
  // actually written, so the lobby map never lists a room that isn't there.
  const writtenPages = rendered.map(r => r.page);
  const artifacts = ['llms.txt', 'sitemap.xml', 'habitability.json'];

  writeFileSync(join(DIST, 'llms.txt'), generateLlmsTxt(writtenPages, siteConfig), 'utf-8');
  log('  ✓ llms.txt generated');

  writeFileSync(join(DIST, 'sitemap.xml'), generateSitemap(writtenPages, siteConfig), 'utf-8');
  log('  ✓ sitemap.xml generated');

  // Emit rss.xml only when there are notebook entries to syndicate.
  if (hasFeed) {
    writeFileSync(join(DIST, 'rss.xml'), generateRssFeed(writtenPages, siteConfig), 'utf-8');
    artifacts.push('rss.xml');
    log('  ✓ rss.xml generated');
  }

  // Step 14: Write habitability report
  const report = {
    timestamp: new Date().toISOString(),
    pages: auditResults.map(r => ({
      file: r.filePath,
      slug: r.slug,
      output: r.output,
      tier: r.tier,
      score: r.score,
      pass: r.pass,
      checks: r.checks
    })),
    artifacts,
    summary: {
      total: auditResults.length,
      passed: auditResults.filter(r => r.pass).length,
      averageScore: auditResults.length > 0
        ? Math.round(auditResults.reduce((sum, r) => sum + r.score, 0) / auditResults.length)
        : 0
    }
  };
  writeFileSync(join(DIST, 'habitability.json'), JSON.stringify(report, null, 2), 'utf-8');
  log('  ✓ habitability.json generated');

  // Step 15: Remove what the previous build generated and this one didn't.
  const currentOutputs = new Set([...rendered.map(r => r.output), ...artifacts]);
  const pruned = pruneStaleOutput(DIST, previousOutputs, currentOutputs);
  if (pruned.length > 0) {
    log(`  ✓ removed ${pruned.length} stale file(s) from a previous build`);
  }

  // Step 16: Copy public assets
  if (existsSync(PUBLIC_DIR)) {
    cpSync(PUBLIC_DIR, DIST, { recursive: true });
    log('  ✓ public/ assets copied');
  }

  // Step 16b: Copy any additional staticPaths declared in config.
  // Format: [{ from: 'relative-or-absolute path', to: 'dist-subpath' }].
  // Useful for content-repo assets (images, fonts, etc.) that live
  // outside the consumer project's own public/ directory.
  const staticSources = [];
  if (Array.isArray(siteConfig.staticPaths)) {
    for (const sp of siteConfig.staticPaths) {
      if (!sp || !sp.from) continue;
      const src = resolve(projectRoot, sp.from);
      const destSub = (sp.to || '').replace(/^\/+|\/+$/g, '');
      const dest = resolve(DIST, destSub);
      if (dest !== DIST && !dest.startsWith(DIST + sep)) {
        log(`  ⚠ staticPath destination escapes dist/, skipped: ${sp.to}`);
        continue;
      }
      if (!existsSync(src)) {
        log(`  ⚠ staticPath source not found: ${sp.from}`);
        continue;
      }
      staticSources.push(src);
      mkdirSync(dest, { recursive: true });
      cpSync(src, dest, { recursive: true });
      log(`  ✓ staticPath copied: ${sp.from} → dist/${destSub || ''}`);
    }
  }

  // Done. Summary + timing.
  const elapsed = Date.now() - startTime;
  const skipped = notebookErrors.length + notebookAuditFailures.length;

  log('');
  if (skipped === 0) {
    log(`▸ Built in ${elapsed}ms. All pages are habitable.`);
  } else {
    log(
      `▸ Built in ${elapsed}ms. ` +
      `${rendered.length} page(s) written, ${skipped} notebook entry/entries skipped ` +
      `(see warnings above).`
    );
  }
  log('');

  // Everything this build read from. The dev server watches these.
  const watchPaths = [
    CONFIG_PATH,
    ...contentRoots.map(r => r.path),
    voicesPath,
    PUBLIC_DIR,
    ...staticSources,
    join(projectRoot, 'src', 'rooms'),
    join(projectRoot, 'src', 'layouts'),
    join(FRAMEWORK_ROOT, 'src', 'rooms'),
    join(FRAMEWORK_ROOT, 'src', 'layouts'),
  ].filter(p => p && existsSync(p));

  return {
    dist: DIST,
    written: rendered.length,
    skipped,
    drafts,
    elapsed,
    watchPaths: [...new Set(watchPaths)],
  };
}

if (import.meta.main) {
  try {
    const result = await build();
    // When run as a child of the dev server, tell it what to watch.
    if (typeof process.send === 'function') {
      process.send({ type: 'ofd:built', watchPaths: result.watchPaths });
    }
  } catch (err) {
    if (err instanceof BuildError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }
}
