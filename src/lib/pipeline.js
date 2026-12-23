/**
 * One Front Door — Content Pipeline
 *
 * .md → validate frontmatter → parse markdown → inject rooms
 *     → wrap in layout → semantic audit → output
 *
 * Every step is a gate. Content that doesn't meet the contract
 * doesn't get through.
 */

import { readFileSync } from 'fs';
import matter from 'gray-matter';
import { Marked } from 'marked';
import { requireValidFrontmatter, requireValidNotebookFrontmatter } from './schema.js';
import { renderRoom } from './rooms.js';
import { renderPointerCard } from './aggregates.js';
import { escapeHtml, fillSlots, firstMarkdownHeading } from './util.js';

/**
 * OFD's markdown renderer: GitHub-flavored markdown, plus a link renderer
 * that enforces OFD principles at the markdown-to-HTML layer.
 *
 * This is a private Marked instance rather than the shared `marked`
 * singleton, so OFD's options never leak into (or get clobbered by) other
 * code using marked in the same process.
 */
const markdown = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    link({ href, title, tokens }) {
      // Render the link's children properly, so `[**bold** text](url)` and
      // `[![alt](img)](url)` come out as markup rather than literal source.
      const text = this.parser.parseInline(tokens);
      // External links get marked — you know when you're leaving the building
      const isExternal = /^https?:\/\//i.test(href || '');
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      const externalAttrs = isExternal
        ? ' rel="noopener noreferrer" target="_blank"'
        : '';
      // role="img" is what makes the aria-label on this span announceable;
      // a bare <span> has no role, so assistive tech may ignore its label.
      const externalMark = isExternal
        ? ' <span class="external" role="img" aria-label="(external link)">↗</span>'
        : '';
      return `<a href="${escapeHtml(href || '')}"${titleAttr}${externalAttrs}>${text}${externalMark}</a>`;
    }
  }
});

/**
 * Render a markdown string to HTML with OFD's renderer.
 */
export function renderMarkdown(source) {
  return markdown.parse(source);
}

/**
 * Hide code fences and inline code behind placeholders so directive
 * processing can't reach into them — a `::room[...]` or `::feed[...]`
 * shown as an example in documentation must stay an example.
 *
 * Returns the protected text and a `restore` function that puts the
 * original code back.
 */
function protectCode(content) {
  const held = [];
  const hold = (match) => {
    held.push(match);
    return `\x00OFDCODE_${held.length - 1}\x00`;
  };
  const text = content
    .replace(/(```|~~~)[\s\S]*?\1/g, hold)
    .replace(/`[^`]+`/g, hold);
  const restore = (processed) =>
    processed.replace(/\x00OFDCODE_(\d+)\x00/g, (_, idx) => held[Number(idx)]);
  return { text, restore };
}

/**
 * Process room directives in markdown content.
 *
 * Syntax in markdown:
 *   ::room[member]{name="Sage" role="The Question Holder" description="..."}
 *
 * Uses a manual parser to handle quoted values that may contain } and other special chars.
 * Must run BEFORE markdown parsing to avoid HTML escaping, and on content
 * whose code has already been protected (see protectCode).
 */
function processRoomDirectives(content, rooms) {
  const marker = '::room[';
  let result = '';
  let cursor = 0;

  while (cursor < content.length) {
    const start = content.indexOf(marker, cursor);
    if (start === -1) {
      result += content.slice(cursor);
      break;
    }

    // Add everything before the directive
    result += content.slice(cursor, start);

    // Parse room name: ::room[name]
    const nameStart = start + marker.length;
    const nameEnd = content.indexOf(']', nameStart);
    if (nameEnd === -1) {
      result += marker;
      cursor = nameStart;
      continue;
    }
    const roomName = content.slice(nameStart, nameEnd);

    // Expect { after ]
    if (content[nameEnd + 1] !== '{') {
      result += content.slice(start, nameEnd + 1);
      cursor = nameEnd + 1;
      continue;
    }

    // Parse props block with balanced braces, respecting quotes
    const propsStart = nameEnd + 2;
    let i = propsStart;
    let inQuote = false;
    while (i < content.length) {
      if (content[i] === '"' && content[i - 1] !== '\\') {
        inQuote = !inQuote;
      } else if (content[i] === '}' && !inQuote) {
        break;
      }
      i++;
    }

    if (i >= content.length) {
      // Unclosed directive, pass through
      result += content.slice(start, propsStart);
      cursor = propsStart;
      continue;
    }

    const propsStr = content.slice(propsStart, i);
    cursor = i + 1; // skip the closing }

    // Resolve the room
    const room = rooms.get(roomName);
    if (!room) {
      const available = rooms.size > 0 ? [...rooms.keys()].join(', ') : '(none)';
      throw new Error(`Room "${roomName}" not found. Available rooms: ${available}`);
    }

    // Parse props from key="value" pairs
    const props = {};
    const propRegex = /(\w+)="((?:[^"\\]|\\.)*)"/g;
    let propMatch;
    while ((propMatch = propRegex.exec(propsStr)) !== null) {
      props[propMatch[1]] = propMatch[2].replace(/\\"/g, '"');
    }

    result += renderRoom(room, props);
  }

  return result;
}

/**
 * Process heading ID syntax: ## Heading {#custom-id}
 * Converts to: <h2 id="custom-id">Heading</h2>
 *
 * The heading may contain inline markup (`## Using <code>x</code> {#id}`).
 */
function processHeadingIds(html) {
  return html.replace(
    /<(h[1-6])>((?:(?!<\/\1>)[\s\S])*?)\s*\{#([\w-]+)\}\s*<\/\1>/g,
    '<$1 id="$3">$2</$1>'
  );
}

/**
 * Process a single .md page file through the full pipeline.
 * Returns { frontmatter, bodyHtml, slug, filePath, mode } — or null when the
 * page declares `draft: true`. A draft is a room under construction: it is
 * left out of the build entirely, before validation, so it doesn't have to
 * be habitable yet.
 *
 * @param {string} filePath - absolute path to the .md file
 * @param {Map} rooms - loaded room components (from rooms.js)
 * @param {string} pagesDir - root content directory for slug derivation
 * @param {object} options - { mode: 'site' | 'notebook', outputPrefix?: string, locale?: string }
 */
export function processPage(filePath, rooms, pagesDir, options = {}) {
  const mode = options.mode || 'site';
  const raw = readFileSync(filePath, 'utf-8');

  // Step 1: Parse frontmatter
  const { data, content } = matter(raw);

  if (data.draft === true) return null;

  // Step 2: Validate frontmatter — build fails here if invalid.
  // In notebook mode, the body is also passed so a missing title can be
  // derived from the first heading in the body as a last-resort fallback.
  const validatedData = mode === 'notebook'
    ? requireValidNotebookFrontmatter(data, filePath, content)
    : (requireValidFrontmatter(data, filePath), data);

  // Step 3a: In notebook mode, normalize body headings against the layout's
  // h1 (which always renders the frontmatter title).
  //
  //   1. If the body's first heading is an h1, strip it — the layout's h1
  //      already stands for the page. Leaving the body h1 would produce
  //      two h1s and fail the single-h1 audit.
  //   2. If the body's first heading is an h2 that matches the title,
  //      strip it — avoids an h2 echo of the layout's h1.
  //
  // Headings are found outside code fences only, so a `# comment` line in
  // a code sample is never mistaken for the entry's title.
  let body = content;
  if (mode === 'notebook') {
    const first = firstMarkdownHeading(body);
    if (first) {
      const titleMatch =
        typeof validatedData.title === 'string' && first.text === validatedData.title.trim();
      if (first.level === 1 || (first.level === 2 && titleMatch)) {
        body = (body.slice(0, first.start) + body.slice(first.end)).replace(/^\s+/, '');
      }
    }
  }

  // Step 3b: Process directives (before markdown parsing). Code fences and
  // inline code are protected first, so directives shown as examples stay
  // examples.
  const code = protectCode(body);

  const withRooms = rooms.size > 0
    ? processRoomDirectives(code.text, rooms)
    : code.text;

  // ::feed[name] directives become placeholder HTML comments. Feeds need
  // the full page list to render, which isn't available yet in this
  // per-page pipeline. Build.js walks each page after aggregation and
  // substitutes the placeholders with rendered feed HTML. The comment
  // survives markdown parsing untouched.
  const withFeeds = withRooms.replace(
    /::feed\[([a-zA-Z0-9_-]+)\]/g,
    (_, name) => `<!--OFD-FEED:${name}-->`
  );

  // Step 4: Parse markdown to HTML
  const rawHtml = renderMarkdown(code.restore(withFeeds));

  // Step 5: Process heading IDs ({#custom-id} syntax)
  let bodyHtml = processHeadingIds(rawHtml);

  // Step 5b: If this page is external-canonical (lives elsewhere), replace
  // the rendered body with a pointer card. The frontmatter stays available
  // for meta tags, JSON-LD, and the aggregator; only the visible body swaps.
  if (mode === 'notebook' && validatedData.external_canonical === true) {
    bodyHtml = renderPointerCard(validatedData);
  }

  // Step 5c: For notebook traces (audited at Tier B), prepend a visible
  // "Trace" label so readers know what register they're in. Satisfies
  // Luna's safe-legibility requirement that entries be "clearly labeled
  // as Trace." Skipped for external_canonical entries — the pointer card
  // already carries its own context.
  if (
    mode === 'notebook' &&
    validatedData.type === 'trace' &&
    !validatedData.external_canonical
  ) {
    bodyHtml = `<p class="entry-tier-label entry-tier-label-trace">Trace</p>\n` + bodyHtml;
  }

  // Step 6: Derive slug. In site mode, slug comes from the file path.
  // In notebook mode, slug is declared in frontmatter, and the output URL
  // gets prefixed (e.g., /entries/[slug]) with an optional locale segment.
  let slug;
  if (mode === 'notebook') {
    const baseSlug = validatedData.slug;
    const prefix = (options.outputPrefix || '/entries').replace(/\/$/, '');
    const locale = options.locale || validatedData.locale;
    const localeSegment = locale ? `/${locale}` : '';
    slug = `${localeSegment}${prefix}/${baseSlug}`;
  } else {
    const relative = filePath
      .replace(/\\/g, '/')
      .replace(pagesDir.replace(/\\/g, '/'), '')
      .replace(/\.md$/, '')
      .replace(/\/index$/, '/');
    slug = relative === '/' ? '/' : relative.replace(/\/$/, '');
  }

  return {
    frontmatter: validatedData,
    bodyHtml,
    slug,
    filePath,
    mode
  };
}

const DEFAULT_FOOTER =
  '<p class="quiet">Built with <a href="https://github.com/AdaInTheLab/one-front-door">One Front Door</a>.</p>';

/**
 * Wrap a processed page in its layout.
 *
 * Handles both site-mode pages (with frontmatter.heading/purpose) and
 * notebook-mode entries (with frontmatter.title/summary/subtitle), mapping
 * notebook fields onto the layout's slots so the same layout works for both.
 *
 * Text slots (title, description, purpose, heading, nav labels, site name)
 * are HTML-escaped: they come from frontmatter and config as plain text, and
 * land in attributes and text nodes where a stray quote or angle bracket
 * would otherwise break the page. HTML slots (content, footer, custom-head)
 * are inserted as-is.
 *
 * @param {object} page - processed page ({ frontmatter, bodyHtml, slug })
 * @param {string} layoutHtml - layout template with {slot} placeholders
 * @param {Array}  navItems - [{ slug, label }] in display order
 * @param {object} jsonLd - structured data for the page
 * @param {object} [site] - site-level slot values:
 *   siteName   — home link text, and appended to <title>
 *   footer     — raw HTML for the footer (defaults to a framework credit)
 *   customHead — raw HTML appended to <head>
 *   hasFeed    — true when rss.xml is generated; adds the feed links
 */
export function applyLayout(page, layoutHtml, navItems, jsonLd, site = {}) {
  const fm = page.frontmatter;
  const siteName = site.siteName || '';

  // Derive layout slot values based on mode. Notebook entries don't carry
  // purpose/position/heading, they carry title/subtitle/summary — map them.
  const heading = fm.heading || fm.title || '';
  const pageTitle = fm.title || fm.heading || '';
  const description = fm.description || fm.summary || fm.subtitle || fm.purpose || '';
  const purpose = fm.purpose || fm.summary || fm.subtitle || '';

  // The <title> names the room and the building: "Rooms — Site Name".
  // A page already titled with the site's name (typically the front door)
  // doesn't repeat it.
  const title = !siteName || !pageTitle || pageTitle === siteName
    ? (pageTitle || siteName)
    : `${pageTitle} — ${siteName}`;

  // Build navigation. An item is "current" if the page's slug matches
  // exactly OR lives beneath it as a descendant — so /voices lights up on
  // /voices/ada, /burrows/infrastructure lights up Burrows, etc. The root
  // slug '/' is excluded from section-matching (it'd match everything);
  // the home link has its own aria-current slot below.
  const navHtml = navItems.map(item => {
    const base = item.slug;
    const isCurrent =
      base !== '/' &&
      (page.slug === base || page.slug.startsWith(base + '/'));
    const current = isCurrent ? ' aria-current="page"' : '';
    return `<li><a href="${escapeHtml(base)}"${current}>${escapeHtml(item.label)}</a></li>`;
  }).join('\n        ');

  // Feed links only exist when the feed does — a door to /rss.xml on a
  // site that generates no feed is a door that opens onto a wall.
  const feedLink = site.hasFeed
    ? '<link rel="alternate" type="application/rss+xml" title="RSS" href="/rss.xml">'
    : '';
  const feedNav = site.hasFeed
    ? '<li class="nav-rss"><a href="/rss.xml" aria-label="RSS feed of notebook entries">RSS</a></li>'
    : '';

  const footer = typeof site.footer === 'string' && site.footer.trim().length > 0
    ? site.footer
    : DEFAULT_FOOTER;

  // `<` is escaped inside the JSON so that no string value can close the
  // surrounding <script> element early.
  const jsonLdText = JSON.stringify(jsonLd, null, 2).replace(/</g, '\\u003c');

  return fillSlots(layoutHtml, {
    'title': escapeHtml(title),
    'description': escapeHtml(description),
    'purpose': escapeHtml(purpose),
    'heading': escapeHtml(heading),
    'site-name': escapeHtml(siteName),
    'json-ld': jsonLdText,
    'content': page.bodyHtml,
    'nav-items': navHtml,
    'home-current': page.slug === '/' ? ' aria-current="page"' : '',
    'feed-link': feedLink,
    'feed-nav': feedNav,
    'footer': footer,
    'custom-head': typeof site.customHead === 'string' ? site.customHead : '',
  });
}
