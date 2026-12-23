/**
 * One Front Door — Semantic Audit (Habitability Validator)
 *
 * This is not a linter you can ignore. It's a build step that blocks output.
 * A page that fails the audit does not get built. Period.
 *
 * ─── Tiers ────────────────────────────────────────────────────────────
 *
 * As of v0.3, notebook entries with `type: trace` are audited at a relaxed
 * tier designed around Luna's "safe legibility" spec:
 *
 *     The bar is not literary quality, it's safe legibility.
 *
 * Per Koda's two-tier design:
 *
 *   Tier A (shaped):  full 10-rule audit. For notes, myths, manifestos,
 *                     voice pages, tag pages, burrow pages, homepage.
 *
 *   Tier B (trace):   same structural/accessibility rules, but link-text
 *                     downgrades from error to warning (a 2am raw capture
 *                     can have a rough link without blocking the build).
 *                     Adds trace-specific frontmatter checks: the entry
 *                     must be timestamped (error) and should carry at
 *                     least one tag (warning, per Luna's "lightly tagged").
 *
 * Tier is auto-detected from frontmatter.type. No caller changes needed.
 *
 * ─── Command line ─────────────────────────────────────────────────────
 *
 *   bun run audit              # audit every .html file already in dist/
 *   bun run audit -- --verbose # also list the checks that passed
 *
 * Exits 1 if any page fails an error-level check.
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, relative } from 'path';

/**
 * Audit a rendered HTML string for habitability compliance.
 * Returns { pass, score, tier, total, passed, checks, filePath }
 * where Check is { name, pass, message, severity }.
 *
 * @param {string} html - the full rendered page
 * @param {object} [frontmatter] - the page's frontmatter (selects the tier)
 * @param {string} [filePath] - used to identify the page in reports
 * @param {object} [options]
 * @param {boolean} [options.htmlOnly] - skip checks that read frontmatter
 *   rather than HTML. Used when auditing built files, where only the tier
 *   is known.
 */
export function auditHTML(html, frontmatter, filePath, options = {}) {
  const checks = [];
  const context = filePath || 'unknown';
  const isTrace = Boolean(frontmatter && frontmatter.type === 'trace');
  const tier = isTrace ? 'B' : 'A';

  // --- Structural Layer --- (applies to both tiers)

  // 1. Must have semantic root elements (no div soup)
  checks.push(checkSemanticStructure(html, context));

  // 2. Every <section> must have an accessible label
  checks.push(checkSectionLabels(html, context));

  // 3. Heading hierarchy must not skip levels
  checks.push(checkHeadingHierarchy(html, context));

  // 4. No bare <div> as content wrapper
  checks.push(checkNoBareDiv(html, context));

  // --- Narrative Layer ---

  // 5. No mystery-meat links. In Tier B this drops to warning severity:
  //    a raw trace is allowed to have rough link text without blocking
  //    the build. The lint fires either way; only severity changes.
  checks.push(checkLinkText(html, context, isTrace ? 'warning' : 'error'));

  // 6. Images must have meaningful alt text. Stays at error severity
  //    for both tiers — accessibility is part of "safe legibility."
  checks.push(checkImageAlt(html, context));

  // 6b. Every form control has a label, every button a name — for both
  //     tiers. A field nobody can name is a field only some visitors can
  //     fill in.
  checks.push(checkFormLabels(html, context));

  // --- Wayfinding Layer --- (applies to both tiers)

  // 7. Page has a single <h1>
  checks.push(checkSingleH1(html, context));

  // 8. Page has at most one <main>
  checks.push(checkSingleMain(html, context));

  // 9. Nav exists and has links
  checks.push(checkNavigation(html, context));

  // --- Atmosphere Layer ---

  // 10. No inline styles (atmosphere lives in CSS, not markup)
  checks.push(checkNoInlineStyles(html, context));

  // --- Tier B (trace) frontmatter checks ---
  //
  // Luna's safe-legibility floor, applied only to traces.
  if (isTrace && !options.htmlOnly) {
    checks.push(checkTraceTimestamped(frontmatter, context));
    checks.push(checkTraceTagged(frontmatter, context));
  }

  // Score
  const passed = checks.filter(c => c.pass).length;
  const total = checks.length;
  const blocked = checks.filter(c => !c.pass && c.severity === 'error');

  return {
    pass: blocked.length === 0,
    score: Math.round((passed / total) * 100),
    tier,
    total,
    passed,
    checks,
    filePath: context
  };
}

// --- Individual Checks ---

function checkSemanticStructure(html, ctx) {
  const semanticTags = ['<article', '<section', '<nav', '<aside', '<header', '<footer', '<main'];
  const hasSemantic = semanticTags.some(tag => html.includes(tag));
  return {
    name: 'semantic-structure',
    pass: hasSemantic,
    message: hasSemantic
      ? 'Page uses semantic HTML elements.'
      : 'Page has no semantic structure — needs <article>, <section>, <nav>, etc.',
    severity: 'error'
  };
}

function checkSectionLabels(html, ctx) {
  // A label only counts if it says something: aria-label="" names nothing.
  const sections = html.match(/<section\b[^>]*>/gi) || [];
  const labeled = /\baria-label(?:ledby)?\s*=\s*(["'])\s*[^\s"'][^"']*\1/i;
  const unlabeled = sections.filter(tag => !labeled.test(tag));
  const pass = unlabeled.length === 0;
  return {
    name: 'section-labels',
    pass,
    message: pass
      ? 'All sections have accessible labels.'
      : `${unlabeled.length} section(s) without aria-label or aria-labelledby — a room needs a name.`,
    severity: 'error'
  };
}

function checkHeadingHierarchy(html, ctx) {
  const headings = [...html.matchAll(/<h([1-6])/g)].map(m => parseInt(m[1]));
  let pass = true;
  let message = 'Heading hierarchy is correct.';

  for (let i = 1; i < headings.length; i++) {
    if (headings[i] > headings[i - 1] + 1) {
      pass = false;
      message = `Heading hierarchy skips from h${headings[i - 1]} to h${headings[i]} — the floor plan has gaps.`;
      break;
    }
  }

  return { name: 'heading-hierarchy', pass, message, severity: 'error' };
}

function checkNoBareDiv(html, ctx) {
  // Allow divs with explicit roles, but flag bare <div> used as content containers
  const bareDiv = /<div(?![^>]*role=)[^>]*>/g;
  const matches = html.match(bareDiv);
  const pass = !matches || matches.length === 0;
  return {
    name: 'no-bare-div',
    pass,
    message: pass
      ? 'No bare <div> elements found.'
      : `${matches.length} bare <div>(s) found — use semantic elements or add a role.`,
    severity: 'warning'
  };
}

// Link text that tells a reader nothing about where the door leads.
const MYSTERY_MEAT = new Set(['click here', 'learn more', 'read more', 'here', 'link', 'this']);

/**
 * Reduce a link's inner HTML to the text a reader actually gets: nested
 * markup is unwrapped, images contribute their alt text, and OFD's own
 * external-link mark (↗) is dropped — it's a sign on the door, not the
 * door's name.
 */
function linkTextOf(innerHtml) {
  return innerHtml
    .replace(/<span class="external"[^>]*>[\s\S]*?<\/span>/gi, '')
    .replace(/<img\b[^>]*?\balt="([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, '')
    .replace(/&[#\w]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function checkLinkText(html, ctx, severity = 'error') {
  const mystery = [];
  let unnamed = 0;

  for (const [, attrs, inner] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (!/\bhref\s*=/i.test(attrs)) continue; // a named anchor, not a link

    const text = linkTextOf(inner);
    if (text === '') {
      // No readable text at all. An aria-label still gives the link a name.
      if (!/\baria-label(?:ledby)?\s*=\s*(["'])\s*[^\s"'][^"']*\1/i.test(attrs)) unnamed++;
      continue;
    }

    // Compare without surrounding punctuation, so "here." and "Read more »"
    // are recognized for what they are.
    const bare = text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (MYSTERY_MEAT.has(bare)) mystery.push(text);
  }

  const problems = [];
  if (mystery.length > 0) {
    const quoted = [...new Set(mystery)].map(t => `"${t}"`).join(', ');
    problems.push(`${mystery.length} mystery-meat link(s) found (${quoted})`);
  }
  if (unnamed > 0) {
    problems.push(`${unnamed} link(s) with no text at all`);
  }

  const pass = problems.length === 0;
  return {
    name: 'link-text',
    pass,
    message: pass
      ? 'All links have descriptive text.'
      : `${problems.join('; ')} — doors need signs.`,
    severity
  };
}

function checkTraceTimestamped(fm, ctx) {
  const dated = fm && (fm.published_at || fm.published);
  const pass = Boolean(dated);
  return {
    name: 'trace-timestamped',
    pass,
    message: pass
      ? 'Trace is timestamped.'
      : 'Trace requires published_at — a moment without a date is hard to come back to.',
    severity: 'error'
  };
}

function checkTraceTagged(fm, ctx) {
  const tags = fm && fm.tags;
  const hasTags = Array.isArray(tags) && tags.length > 0;
  return {
    name: 'trace-tagged',
    pass: hasTags,
    message: hasTags
      ? `Trace carries ${tags.length} tag(s) — findable later.`
      : 'Trace should carry at least one tag so it can be found later. Lightly tagged is enough.',
    severity: 'warning'
  };
}

function checkImageAlt(html, ctx) {
  const imgs = [...html.matchAll(/<img[^>]*>/g)];
  if (imgs.length === 0) {
    return { name: 'image-alt', pass: true, message: 'No images to audit.', severity: 'error' };
  }

  const bad = imgs.filter(m => {
    const tag = m[0];
    const altMatch = tag.match(/alt="([^"]*)"/);
    if (!altMatch) return true; // no alt at all
    const alt = altMatch[1].trim().toLowerCase();
    return alt === '' || alt === 'image' || alt === 'photo' || alt === 'picture' || alt === 'img';
  });

  const pass = bad.length === 0;
  return {
    name: 'image-alt',
    pass,
    message: pass
      ? 'All images have meaningful alt text.'
      : `${bad.length} image(s) with missing or meaningless alt text: ${listTags(bad.map(m => m[0]), ['src'])} — ` +
        'say what each one shows in its alt attribute.',
    severity: 'error'
  };
}

/**
 * Describe a tag briefly enough to find it in the source: its name plus the
 * first of the given attributes it has. `<input name="email">`.
 */
function describeTag(tag, attrs) {
  const name = (tag.match(/^<\s*([a-zA-Z0-9-]+)/) || [])[1] || 'element';
  for (const attr of attrs) {
    const m = tag.match(new RegExp(`\\s${attr}="([^"]*)"`));
    if (m && m[1].trim() !== '') return `<${name} ${attr}="${m[1]}">`;
  }
  return `<${name}>`;
}

function listTags(tags, attrs, limit = 4) {
  const shown = tags.slice(0, limit).map(t => describeTag(t, attrs));
  const more = tags.length > limit ? `, and ${tags.length - limit} more` : '';
  return shown.join(', ') + more;
}

function attrValue(tag, attr) {
  const m = tag.match(new RegExp(`\\s${attr}="([^"]*)"`));
  return m ? m[1] : null;
}

/**
 * Every form control needs an accessible name:
 *
 *   input / select / textarea — a <label for="its-id">, a <label> wrapped
 *     around it, or an aria-label / aria-labelledby
 *   button — text inside it, or an aria-label / aria-labelledby
 *
 * Placeholders and title attributes don't count: one disappears as soon as
 * typing starts, the other is never read out by some screen readers.
 */
function checkFormLabels(html, ctx) {
  const visible = html.replace(/<!--[\s\S]*?-->/g, '');
  const NAMELESS_OK = new Set(['hidden', 'submit', 'reset']);

  // Text of every <label for="...">, by the id it points at.
  const labelFor = new Map();
  for (const m of visible.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)) {
    const target = attrValue(`<label${m[1]}>`, 'for');
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    if (target && text) labelFor.set(target, text);
  }
  // Where <label> elements with text start and end, for wrapped controls.
  const labelRanges = [...visible.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)]
    .filter(m => m[1].replace(/<[^>]+>/g, '').trim() !== '')
    .map(m => [m.index, m.index + m[0].length]);

  const named = (tag) =>
    (attrValue(tag, 'aria-label') || '').trim() !== '' ||
    (attrValue(tag, 'aria-labelledby') || '').trim() !== '';

  const unlabeled = [];
  let total = 0;

  for (const m of visible.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0];
    const type = (attrValue(tag, 'type') || 'text').toLowerCase();
    if (m[1] === 'input' && NAMELESS_OK.has(type)) continue;
    total++;
    if (named(tag)) continue;
    if (m[1] === 'input' && type === 'button' && (attrValue(tag, 'value') || '').trim() !== '') continue;
    if (m[1] === 'input' && type === 'image' && (attrValue(tag, 'alt') || '').trim() !== '') continue;
    const id = attrValue(tag, 'id');
    if (id && labelFor.has(id)) continue;
    if (labelRanges.some(([from, to]) => m.index > from && m.index < to)) continue;
    unlabeled.push(tag);
  }

  for (const m of visible.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) {
    total++;
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    if (named(tag)) continue;
    const text = m[1].replace(/<[^>]+>/g, '').trim();
    const imgAlt = /<img\b[^>]*\salt="\s*[^"\s][^"]*"/.test(m[1]);
    if (text !== '' || imgAlt) continue;
    unlabeled.push(tag);
  }

  if (total === 0) {
    return { name: 'form-labels', pass: true, message: 'No form controls to audit.', severity: 'error' };
  }

  const pass = unlabeled.length === 0;
  return {
    name: 'form-labels',
    pass,
    message: pass
      ? 'Every form control has a label.'
      : `${unlabeled.length} form control(s) with no label: ${listTags(unlabeled, ['name', 'id', 'type'])} — ` +
        'give each field a <label for="its-id">, and each button some text. A field without a name is a door without a sign.',
    severity: 'error'
  };
}

function checkSingleH1(html, ctx) {
  const h1s = html.match(/<h1/g);
  const count = h1s ? h1s.length : 0;
  const pass = count === 1;
  return {
    name: 'single-h1',
    pass,
    message: pass
      ? 'Page has exactly one <h1>.'
      : count === 0
        ? 'Page has no <h1> — a room without a name.'
        : `Page has ${count} <h1> elements — a room can only have one name.`,
    severity: 'error'
  };
}

function checkSingleMain(html, ctx) {
  // HTML5 permits at most one visible <main> element per document.
  // Zero is fine (not every snippet carries one); two or more are invalid
  // and signal either a layout+page double-wrap or nested main-regions.
  const mains = html.match(/<main\b/g);
  const count = mains ? mains.length : 0;
  const pass = count <= 1;
  return {
    name: 'single-main',
    pass,
    message: pass
      ? count === 0
        ? 'No <main> element (fine if inherited from layout).'
        : 'Page has exactly one <main>.'
      : `Page has ${count} <main> elements — HTML5 permits at most one per document. Swap inner <main> for <section> or <article>.`,
    severity: 'error'
  };
}

function checkNavigation(html, ctx) {
  const hasNav = html.includes('<nav');
  const hasLinks = hasNav && /<nav[^>]*>[\s\S]*?<a /i.test(html);
  const pass = hasNav && hasLinks;
  return {
    name: 'navigation',
    pass,
    message: pass
      ? 'Page has navigation with links.'
      : !hasNav
        ? 'No <nav> element — the building has no hallways.'
        : 'Nav exists but has no links — hallways without doors.',
    severity: 'error'
  };
}

function checkNoInlineStyles(html, ctx) {
  const inlineStyles = html.match(/style="[^"]+"/g);
  const pass = !inlineStyles || inlineStyles.length === 0;
  return {
    name: 'no-inline-styles',
    pass,
    message: pass
      ? 'No inline styles — atmosphere lives in CSS.'
      : `${inlineStyles.length} inline style(s) found — atmosphere belongs in the stylesheet, not the walls.`,
    severity: 'warning'
  };
}

/**
 * Format audit results for terminal output.
 *
 * @param {Array} results - auditHTML results
 * @param {object} [options]
 * @param {boolean} [options.problemsOnly] - list only the checks that did
 *   not pass, and only the pages that have any. Keeps a large site's report
 *   readable.
 */
export function formatAuditReport(results, options = {}) {
  const lines = [];

  for (const result of results) {
    const checks = options.problemsOnly
      ? result.checks.filter(c => !c.pass)
      : result.checks;
    if (options.problemsOnly && checks.length === 0) continue;

    const icon = result.pass ? '✓' : '✗';
    lines.push(`\n${icon} ${result.filePath} — ${result.score}%`);

    for (const check of checks) {
      const mark = check.pass ? '  ✓' : check.severity === 'error' ? '  ✗' : '  ⚠';
      lines.push(`${mark} ${check.name}: ${check.message}`);
    }
  }

  const allPass = results.every(r => r.pass);
  lines.push('');
  lines.push(allPass
    ? '▸ All pages are habitable.'
    : '▸ Build blocked — fix habitability errors before shipping.'
  );

  return lines.join('\n');
}

// ─── Auditing built output ──────────────────────────────────────────────

function findHtmlFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findHtmlFiles(full));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out.sort();
}

/**
 * Audit every .html file in a built dist/ directory — everything that is
 * about to ship, including any static HTML copied in from public/.
 *
 * Pages the build audited at Tier B (traces) are audited at Tier B here
 * too; the tier is read from dist/habitability.json when it's present.
 *
 * Returns an array of auditHTML results, with filePath relative to distDir.
 */
export function auditDist(distDir) {
  const tiers = new Map();
  const reportPath = join(distDir, 'habitability.json');
  if (existsSync(reportPath)) {
    try {
      const report = JSON.parse(readFileSync(reportPath, 'utf-8'));
      for (const page of report.pages || []) {
        if (page.output) tiers.set(page.output, page.tier);
      }
    } catch {
      // An unreadable report just means every page is audited at Tier A.
    }
  }

  return findHtmlFiles(distDir).map(file => {
    const rel = relative(distDir, file).replace(/\\/g, '/');
    const frontmatter = tiers.get(rel) === 'B' ? { type: 'trace' } : {};
    return auditHTML(readFileSync(file, 'utf-8'), frontmatter, rel, { htmlOnly: true });
  });
}

/**
 * The `audit` command: audit the built pages in ./dist and exit 1 if any
 * of them fails. Shared by `bun src/lib/audit.js` and `ofd audit`.
 */
export function runAuditCli(argv = process.argv.slice(2)) {
  const dist = join(process.cwd(), 'dist');
  const verbose = argv.includes('--verbose') || argv.includes('-v');

  if (!existsSync(dist)) {
    console.error(`\n  ✗ No dist/ directory at ${dist}. Run the build first.\n`);
    process.exit(1);
  }

  const results = auditDist(dist);
  if (results.length === 0) {
    console.error(`\n  ✗ No .html files found in ${dist}.\n`);
    process.exit(1);
  }

  console.log(`\n▸ One Front Door — Auditing ${results.length} page(s) in dist/`);
  console.log(formatAuditReport(results, { problemsOnly: !verbose }));
  console.log('');
  process.exit(results.every(r => r.pass) ? 0 : 1);
}

if (import.meta.main) runAuditCli();
