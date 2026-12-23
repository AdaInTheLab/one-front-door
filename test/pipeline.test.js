import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { processPage, applyLayout, renderMarkdown } from '../src/lib/pipeline.js';
import { parseRoom } from '../src/lib/rooms.js';

const root = mkdtempSync(join(tmpdir(), 'ofd-pipeline-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const rooms = new Map([
  ['member', parseRoom('<room element="li" requires="name">{name}</room>', 'member.ofd')],
]);

const SITE_FM = `purpose: "Test."\nposition: "Root"\nheading: "Test"\nnav:\n  label: "Test"\n  order: 1`;

function write(relPath, frontmatter, body) {
  const file = join(root, relPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `---\n${frontmatter}\n---\n\n${body}\n`);
  return file;
}

const site = (relPath, body, frontmatter = SITE_FM) =>
  processPage(write(relPath, frontmatter, body), rooms, root);

const entry = (relPath, frontmatter, body, options = {}) =>
  processPage(write(relPath, frontmatter, body), rooms, root, { mode: 'notebook', ...options });

describe('renderMarkdown', () => {
  test('marks external links and leaves internal ones alone', () => {
    const html = renderMarkdown('[Bun](https://bun.sh) and [docs](/docs)');
    expect(html).toContain('<a href="https://bun.sh" rel="noopener noreferrer" target="_blank">Bun <span class="external"');
    expect(html).toContain('<a href="/docs">docs</a>');
  });

  test('renders markdown inside link text', () => {
    expect(renderMarkdown('[**bold** and `code`](/x)'))
      .toContain('<a href="/x"><strong>bold</strong> and <code>code</code></a>');
  });

  test('escapes link titles and hrefs', () => {
    const html = renderMarkdown('[x](/a?b=1&c=2 "say \\"hi\\"")');
    expect(html).toContain('href="/a?b=1&amp;c=2"');
    expect(html).toContain('title="say &quot;hi&quot;"');
  });
});

describe('processPage — site mode', () => {
  test('derives slugs from the file path', () => {
    expect(site('index.md', 'x').slug).toBe('/');
    expect(site('docs/index.md', 'x').slug).toBe('/docs');
    expect(site('docs/guides/rooms.md', 'x').slug).toBe('/docs/guides/rooms');
  });

  test('fails on invalid frontmatter', () => {
    expect(() => site('bad.md', 'x', 'heading: "Only this"')).toThrow(/purpose is required/);
  });

  test('returns null for a draft, without validating it', () => {
    expect(site('wip.md', 'x', 'draft: true')).toBeNull();
  });

  test('renders room directives', () => {
    expect(site('rooms.md', '<ul>\n::room[member]{name="Sage"}\n</ul>').bodyHtml)
      .toContain('<li>\nSage\n</li>');
  });

  test('fails on an unknown room, naming the ones that exist', () => {
    expect(() => site('nope.md', '::room[nope]{a="b"}')).toThrow(/Room "nope" not found. Available rooms: member/);
  });

  test('leaves directives inside code alone', () => {
    const html = site('code.md', [
      'Inline `::room[member]{name="X"}` and `::feed[recent-by-voice]`.',
      '',
      '```markdown',
      '::room[member]{name="Sage"}',
      '::feed[recent-by-voice]',
      '```',
    ].join('\n')).bodyHtml;
    expect(html).toContain('::room[member]{name=&quot;Sage&quot;}');
    expect(html).toContain('<code>::feed[recent-by-voice]</code>');
    expect(html).not.toContain('OFD-FEED');
    expect(html).not.toContain('<li>');
  });

  test('turns a feed directive into a placeholder for the build', () => {
    expect(site('feed.md', '::feed[recent-by-voice]').bodyHtml).toContain('<!--OFD-FEED:recent-by-voice-->');
  });

  test('applies {#id} to headings, including ones with inline markup', () => {
    const html = site('ids.md', '## Plain {#plain}\n\n## Using `code` here {#with-code}').bodyHtml;
    expect(html).toContain('<h2 id="plain">Plain</h2>');
    expect(html).toContain('<h2 id="with-code">Using <code>code</code> here</h2>');
  });
});

describe('processPage — notebook mode', () => {
  const FM = 'slug: first-light\ntitle: "First Light"\ntype: note\nauthor: Sage';

  test('builds the slug from prefix, locale and frontmatter slug', () => {
    expect(entry('n/a.md', FM, 'x').slug).toBe('/entries/first-light');
    expect(entry('n/b.md', FM, 'x', { outputPrefix: '/notes/', locale: 'en' }).slug).toBe('/en/notes/first-light');
  });

  test('strips a leading h1, since the layout supplies it', () => {
    const html = entry('n/c.md', FM, '# First Light\n\nBody text.').bodyHtml;
    expect(html).not.toContain('<h1');
    expect(html).toContain('<p>Body text.</p>');
  });

  test('strips a leading h2 only when it echoes the title', () => {
    expect(entry('n/d.md', FM, '## First Light\n\nBody.').bodyHtml).not.toContain('<h2');
    expect(entry('n/e.md', FM, '## Something Else\n\nBody.').bodyHtml).toContain('<h2>Something Else</h2>');
  });

  test('never strips a # comment out of a code sample', () => {
    const html = entry('n/f.md', FM, 'Run this:\n\n```bash\n# install deps\nbun install\n```').bodyHtml;
    expect(html).toContain('# install deps');
  });

  test('labels traces', () => {
    const fm = 'slug: t\ntitle: T\ntype: trace\nauthor: Sage\npublished_at: 2026-01-01';
    expect(entry('n/g.md', fm, 'x').bodyHtml).toStartWith('<p class="entry-tier-label entry-tier-label-trace">Trace</p>');
  });

  test('replaces the body of an external-canonical entry with a pointer card', () => {
    const fm = 'slug: p\ntitle: P\ntype: link\nauthor: Koda\nexternal_canonical: true\ncanonical_url: "https://example.org/p"';
    const html = entry('n/h.md', fm, 'This body is not shown.').bodyHtml;
    expect(html).toContain('class="pointer-card"');
    expect(html).toContain('href="https://example.org/p"');
    expect(html).not.toContain('not shown');
  });
});

describe('applyLayout', () => {
  const layout = [
    '<title>{title}</title>',
    '<meta name="description" content="{description}">',
    '<meta name="purpose" content="{purpose}">',
    '{feed-link}',
    '<script type="application/ld+json">{json-ld}</script>',
    '{custom-head}',
    '<a href="/"{home-current}>{site-name}</a><ul>{nav-items}{feed-nav}</ul>',
    '<main><h1>{heading}</h1>{content}</main>',
    '<footer>{footer}</footer>',
  ].join('\n');

  const page = (overrides = {}) => ({
    slug: '/docs/rooms',
    bodyHtml: '<p>Body.</p>',
    frontmatter: { heading: 'Rooms', purpose: 'Explain rooms.' },
    ...overrides,
  });
  const nav = [{ slug: '/', label: 'Home' }, { slug: '/docs', label: 'Docs' }, { slug: '/about', label: 'About' }];

  test('fills every slot', () => {
    const html = applyLayout(page(), layout, nav, { name: 'Rooms' }, { siteName: 'Lab' });
    expect(html).toContain('<title>Rooms — Lab</title>');
    expect(html).toContain('<meta name="purpose" content="Explain rooms.">');
    expect(html).toContain('<h1>Rooms</h1><p>Body.</p>');
    expect(html).toContain('<a href="/">Lab</a>');
    expect(html).not.toMatch(/\{[a-z-]+\}/);
  });

  test('does not repeat the site name on a page that already carries it', () => {
    const html = applyLayout(page({ slug: '/', frontmatter: { heading: 'Lab' } }), layout, nav, {}, { siteName: 'Lab' });
    expect(html).toContain('<title>Lab</title>');
    expect(html).toContain('<a href="/" aria-current="page">Lab</a>');
  });

  test('marks the current section in the nav, but not the root for everything', () => {
    const html = applyLayout(page(), layout, nav, {}, {});
    expect(html).toContain('<li><a href="/docs" aria-current="page">Docs</a></li>');
    expect(html).toContain('<li><a href="/">Home</a></li>');
    expect(html).toContain('<li><a href="/about">About</a></li>');
  });

  test('escapes frontmatter text in attributes and text nodes', () => {
    const fm = { heading: 'R&D <Lab>', purpose: 'Say "hello" & wave.' };
    const html = applyLayout(page({ frontmatter: fm }), layout, [{ slug: '/x', label: 'Q&A' }], {}, { siteName: 'A & B' });
    expect(html).toContain('<h1>R&amp;D &lt;Lab&gt;</h1>');
    expect(html).toContain('content="Say &quot;hello&quot; &amp; wave."');
    expect(html).toContain('>Q&amp;A</a>');
    expect(html).toContain('>A &amp; B</a>');
  });

  test('inserts body content literally, replacement patterns and all', () => {
    const body = "<p>Costs $$5. Regex tokens: $& and $'. A {heading} in braces.</p>";
    expect(applyLayout(page({ bodyHtml: body }), layout, nav, {}, {})).toContain(body);
  });

  test('keeps JSON-LD from closing its own script element', () => {
    const html = applyLayout(page(), layout, nav, { description: '</script><script>alert(1)</script>' }, {});
    expect(html).not.toContain('</script><script>alert(1)');
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
    expect(JSON.parse(json).description).toBe('</script><script>alert(1)</script>');
  });

  test('adds feed links only when there is a feed', () => {
    expect(applyLayout(page(), layout, nav, {}, {})).not.toContain('rss.xml');
    const withFeed = applyLayout(page(), layout, nav, {}, { hasFeed: true });
    expect(withFeed).toContain('<link rel="alternate" type="application/rss+xml"');
    expect(withFeed).toContain('<li class="nav-rss">');
  });

  test('uses the configured footer and head, or a default footer', () => {
    const custom = applyLayout(page(), layout, nav, {}, { footer: '<p>Mine</p>', customHead: '<meta name="x">' });
    expect(custom).toContain('<footer><p>Mine</p></footer>');
    expect(custom).toContain('<meta name="x">');
    expect(applyLayout(page(), layout, nav, {}, {})).toContain('Built with <a href="https://github.com/AdaInTheLab/one-front-door">');
  });

  test('maps notebook fields onto the same slots', () => {
    const fm = { title: 'First Light', summary: 'A short note.' };
    const html = applyLayout(page({ frontmatter: fm }), layout, nav, {}, {});
    expect(html).toContain('<h1>First Light</h1>');
    expect(html).toContain('<meta name="description" content="A short note.">');
  });
});
