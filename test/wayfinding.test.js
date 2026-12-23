import { describe, expect, test } from 'bun:test';
import { generateLlmsTxt, generateJsonLd, generateSitemap, generateRssFeed } from '../src/lib/wayfinding.js';
import { generateAggregatePages, renderEntryFilingFooter, renderRecentByVoice } from '../src/lib/aggregates.js';
import { auditHTML } from '../src/lib/audit.js';

const site = {
  siteName: 'Lab & Co',
  siteDescription: 'A test site.',
  siteUrl: 'https://lab.test',
  members: [{ name: 'Sage', role: 'Researcher', model: 'Claude' }],
  contact: [{ label: 'GitHub', url: 'https://github.com/lab' }],
};

const home = {
  slug: '/', mode: 'site',
  frontmatter: { heading: 'Lab', purpose: 'The front door.', nav: { label: 'Home', order: 1 } },
};
const docs = {
  slug: '/docs', mode: 'site',
  frontmatter: { heading: 'Docs', purpose: 'How it works.', nav: { label: 'Docs', order: 2 } },
};
const note = (slug, extra = {}) => ({
  slug: `/entries/${slug}`, mode: 'notebook', bodyHtml: '<p>x</p>', filePath: `${slug}.md`,
  frontmatter: { slug, title: `Title of ${slug}`, type: 'note', author: 'Sage', ...extra },
});

describe('llms.txt', () => {
  test('maps the building: purpose, rooms in nav order, entries newest first, people, contact', () => {
    const txt = generateLlmsTxt(
      [docs, home, note('old', { published_at: '2025-01-01' }), note('new', { published_at: new Date('2026-03-04') })],
      site
    );
    expect(txt).toStartWith('# Lab & Co\n\n> A test site.\n');
    expect(txt).toContain('## What This Place Is\n\nThe front door.');
    expect(txt.indexOf('- / — Home.')).toBeLessThan(txt.indexOf('- /docs — Docs.'));
    expect(txt.indexOf('/entries/new')).toBeLessThan(txt.indexOf('/entries/old'));
    expect(txt).toContain('- /entries/new — "Title of new" by Sage [note] (2026-03-04)');
    expect(txt).toContain('- Sage — Researcher. Claude model.');
    expect(txt).toContain('- GitHub: https://github.com/lab');
  });
});

describe('sitemap', () => {
  test('lists every page, XML-escaped, with the front door at the bare site URL', () => {
    const xml = generateSitemap([home, { slug: '/tags/q&a', frontmatter: {} }], site);
    expect(xml).toContain('<loc>https://lab.test</loc>');
    expect(xml).toContain('<loc>https://lab.test/tags/q&amp;a</loc>');
  });
});

describe('JSON-LD', () => {
  test('describes a site page as a WebPage within the site', () => {
    expect(generateJsonLd(docs, site)).toMatchObject({
      '@type': 'WebPage', name: 'Docs', description: 'How it works.', url: 'https://lab.test/docs',
      isPartOf: { '@type': 'WebSite', name: 'Lab & Co', url: 'https://lab.test' },
    });
  });

  test('describes a notebook entry as an Article with authorship', () => {
    const ld = generateJsonLd(
      note('n', { author: ['Ada', { name: 'Sage' }], published_at: new Date('2026-03-04'), tags: ['a', 'b'] }),
      site
    );
    expect(ld).toMatchObject({
      '@type': 'Article',
      author: [{ '@type': 'Person', name: 'Ada' }, { '@type': 'Person', name: 'Sage' }],
      datePublished: '2026-03-04',
      keywords: 'a, b',
    });
  });

  test('honors a schema override', () => {
    expect(generateJsonLd({ ...docs, frontmatter: { ...docs.frontmatter, schema: 'AboutPage' } }, site)['@type'])
      .toBe('AboutPage');
  });
});

describe('RSS', () => {
  test('syndicates notebook entries only, newest first, escaped', () => {
    const xml = generateRssFeed(
      [home, note('old', { published_at: '2025-01-01' }), note('new', { published_at: '2026-03-04', title: 'Q & A', tags: ['x'] })],
      site
    );
    expect(xml).toContain('<title>Lab &amp; Co</title>');
    expect(xml).toContain('<title>Q &amp; A</title>');
    expect(xml).toContain('<pubDate>Wed, 04 Mar 2026 00:00:00 GMT</pubDate>');
    expect(xml).toContain('<category>x</category>');
    expect(xml.indexOf('/entries/new')).toBeLessThan(xml.indexOf('/entries/old'));
    expect(xml).not.toContain('<link>https://lab.test/docs</link>');
  });

  test('points external-canonical entries at their real home', () => {
    const xml = generateRssFeed(
      [note('p', { external_canonical: true, canonical_url: 'https://elsewhere.test/p' })],
      site
    );
    expect(xml).toContain('<link>https://elsewhere.test/p</link>');
    expect(xml).toContain('<guid isPermaLink="false">https://lab.test/entries/p</guid>');
  });
});

describe('aggregate pages', () => {
  const entries = [
    note('one', { author: ['Ada', 'Sage'], tags: ['AI Ethics', 'care'], published_at: '2026-01-01' }),
    note('two', { author: 'Sage', tags: ['ai-ethics'], type: 'trace', published_at: '2026-02-01' }),
  ];
  const burrows = [
    { slug: 'field-notes', name: 'Field Notes', lede: 'Traces.', includes_types: ['trace'] },
    { slug: 'letters', name: 'Letters' },
  ];
  const pages = generateAggregatePages([home, ...entries], new Map(), { burrows });
  const bySlug = new Map(pages.map(p => [p.slug, p]));

  test('generates an index and a page per voice, tag and burrow', () => {
    expect([...bySlug.keys()].sort()).toEqual([
      '/burrows', '/burrows/field-notes', '/burrows/letters',
      '/tags', '/tags/ai-ethics', '/tags/care',
      '/voices', '/voices/ada', '/voices/sage',
    ]);
  });

  test('only the index pages join the navigation', () => {
    expect(pages.filter(p => p.frontmatter.nav).map(p => p.slug).sort()).toEqual(['/burrows', '/tags', '/voices']);
  });

  test('tags that differ only in spelling share one page', () => {
    const tag = bySlug.get('/tags/ai-ethics');
    expect(tag.frontmatter.heading).toBe('#AI Ethics');
    expect(tag.bodyHtml).toContain('/entries/one');
    expect(tag.bodyHtml).toContain('/entries/two');
    expect(bySlug.get('/tags').bodyHtml).toContain('<a href="/tags/ai-ethics">AI Ethics</a> <span class="count">(2)</span>');
  });

  test('a voice page lists that voice’s entries, newest first', () => {
    const body = bySlug.get('/voices/sage').bodyHtml;
    expect(body.indexOf('/entries/two')).toBeLessThan(body.indexOf('/entries/one'));
    expect(bySlug.get('/voices/ada').bodyHtml).not.toContain('/entries/two');
  });

  test('burrows collect entries by type; an empty burrow still has a room', () => {
    expect(bySlug.get('/burrows/field-notes').bodyHtml).toContain('/entries/two');
    expect(bySlug.get('/burrows/field-notes').bodyHtml).not.toContain('/entries/one');
    expect(bySlug.get('/burrows/letters').bodyHtml).toContain('No entries in this burrow yet');
  });

  test('an explicit burrow list overrides type inference', () => {
    const [entry] = [note('three', { type: 'trace', burrow: ['letters'] })];
    const out = generateAggregatePages([entry], new Map(), { burrows });
    expect(out.find(p => p.slug === '/burrows/letters').bodyHtml).toContain('/entries/three');
    expect(out.find(p => p.slug === '/burrows/field-notes').bodyHtml).not.toContain('/entries/three');
  });

  test('a voice with a profile but no entries still gets a page', () => {
    const profiles = new Map([['miso', { voice: 'Miso', lede: 'Warm, sharp.', bodyHtml: '<p>Hello.</p>' }]]);
    const out = generateAggregatePages([], profiles);
    expect(out.map(p => p.slug)).toEqual(['/voices', '/voices/miso']);
  });

  test('profile markup passes the audit the framework applies to everyone else', () => {
    const profiles = new Map([['sage', {
      voice: 'Sage', role: 'Researcher', lede: 'Questions first.', bodyHtml: '<p>Hello.</p>',
      portrait: '/img/sage.png', portrait_alt: 'A fox in lamplight', pinned: 'one',
    }]]);
    const withBurrowDescription = [{ ...burrows[0], description: '<p>About traces.</p>' }];
    const out = generateAggregatePages(entries, profiles, { burrows: withBurrowDescription });

    for (const slug of ['/voices/sage', '/burrows/field-notes']) {
      const page = out.find(p => p.slug === slug);
      const html = `<nav><a href="/">Home</a></nav><main><h1>${page.frontmatter.heading}</h1>${page.bodyHtml}</main>`;
      const failed = auditHTML(html, page.frontmatter, slug).checks.filter(c => !c.pass);
      expect(failed).toEqual([]);
    }
  });

  test('escapes names that come from frontmatter', () => {
    const out = generateAggregatePages([note('x', { author: 'A <b>', tags: ['<i>'] })]);
    const voices = out.find(p => p.slug === '/voices').bodyHtml;
    expect(voices).toContain('A &lt;b&gt;');
    expect(voices).not.toContain('<b>');
  });
});

describe('entry filing footer', () => {
  test('links each author and each burrow the entry is filed in', () => {
    const html = renderEntryFilingFooter(
      { author: ['Ada', 'Sage'], type: 'trace' },
      [{ slug: 'field-notes', name: 'Field Notes', includes_types: ['trace'] }]
    );
    expect(html).toContain('<a class="entry-voice-chip" href="/voices/ada">Ada</a>');
    expect(html).toContain('<a class="entry-voice-chip" href="/voices/sage">Sage</a>');
    expect(html).toContain('<a class="entry-burrow-chip" href="/burrows/field-notes">Field Notes</a>');
  });

  test('is empty when there is nothing to file under', () => {
    expect(renderEntryFilingFooter({}, [])).toBe('');
  });
});

describe('recent-by-voice feed', () => {
  test('shows the newest entry per voice, newest voice first', () => {
    const html = renderRecentByVoice([
      note('ada-old', { author: 'Ada', published_at: '2025-01-01' }),
      note('sage-old', { author: 'Sage', published_at: '2025-06-01' }),
      note('sage-new', { author: 'Sage', published_at: '2026-01-01' }),
    ]);
    expect(html).toContain('/entries/sage-new');
    expect(html).not.toContain('/entries/sage-old');
    expect(html.indexOf('/entries/sage-new')).toBeLessThan(html.indexOf('/entries/ada-old'));
  });

  test('renders nothing when there are no entries', () => {
    expect(renderRecentByVoice([home])).toBe('');
  });
});
