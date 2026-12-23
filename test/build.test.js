import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { build, BuildError } from '../src/lib/build.js';
import { auditDist } from '../src/lib/audit.js';

// Each test builds a throwaway project in its own temp directory.
const projects = [];
afterEach(() => {
  while (projects.length > 0) rmSync(projects.pop(), { recursive: true, force: true });
});

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'ofd-build-'));
  projects.push(root);
  const write = (rel, content) => {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  for (const [rel, content] of Object.entries(files)) write(rel, content);
  return {
    root,
    write,
    remove: (rel) => rmSync(join(root, rel), { force: true }),
    read: (rel) => readFileSync(join(root, 'dist', rel), 'utf-8'),
    has: (rel) => existsSync(join(root, 'dist', rel)),
    build: () => build({ projectRoot: root, quiet: true }),
  };
}

const sitePage = (heading, order, body = 'Welcome.', extra = '') =>
  `---\npurpose: "The ${heading} room."\nposition: "Root"\nheading: "${heading}"\nnav:\n  label: "${heading}"\n  order: ${order}\n${extra}---\n\n${body}\n`;

const entry = (slug, extra = '', body = 'An entry.') =>
  `---\nslug: ${slug}\ntitle: "Entry ${slug}"\ntype: note\nauthor: Sage\npublished_at: 2026-01-01\n${extra}---\n\n${body}\n`;

const NOTEBOOK_CONFIG = `export default {
  siteName: 'Test Lab',
  siteUrl: 'https://lab.test/',
  contentRoots: [
    { path: 'src/pages', mode: 'site' },
    { path: 'notes', mode: 'notebook' },
  ],
};\n`;

async function blocked(p) {
  try {
    await p.build();
  } catch (err) {
    expect(err).toBeInstanceOf(BuildError);
    return err.message;
  }
  throw new Error('expected the build to be blocked');
}

describe('a site-mode build', () => {
  test('writes pages, wayfinding and a report', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/docs/index.md': sitePage('Docs', 2),
      'public/style.css': 'body{}',
    });
    const result = await p.build();

    expect(result).toMatchObject({ written: 2, skipped: 0, drafts: 0 });
    expect(p.read('index.html')).toContain('<h1>Home</h1>');
    expect(p.read('docs/index.html')).toContain('<li><a href="/docs" aria-current="page">Docs</a></li>');
    expect(p.read('llms.txt')).toContain('- /docs — Docs. The Docs room.');
    expect(p.read('sitemap.xml')).toContain('<loc>https://example.com/docs</loc>');
    expect(p.has('style.css')).toBe(true);

    const report = JSON.parse(p.read('habitability.json'));
    expect(report.summary).toEqual({ total: 2, passed: 2, averageScore: 100 });
    expect(report.pages.map(pg => pg.output).sort()).toEqual(['docs/index.html', 'index.html']);
  });

  test('offers no feed link when there is no feed', async () => {
    const p = project({ 'src/pages/index.md': sitePage('Home', 1) });
    await p.build();
    expect(p.has('rss.xml')).toBe(false);
    const html = p.read('index.html');
    expect(html).not.toContain('application/rss+xml');
    expect(html).not.toContain('href="/rss.xml"');
  });

  test('uses the configured site name, and a siteUrl with a trailing slash', async () => {
    const p = project({
      'ofd.config.js': `export default { siteName: 'Test Lab', siteUrl: 'https://lab.test/' };\n`,
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/about.md': sitePage('About', 2),
    });
    await p.build();
    expect(p.read('about/index.html')).toContain('<title>About — Test Lab</title>');
    expect(p.read('about/index.html')).toContain('class="nav-home">Test Lab</a>');
    expect(p.read('sitemap.xml')).toContain('<loc>https://lab.test/about</loc>');
  });

  test('leaves drafts out', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/wip.md': sitePage('Unfinished', 2, 'Soon.', 'draft: true\n'),
    });
    const result = await p.build();
    expect(result).toMatchObject({ written: 1, drafts: 1 });
    expect(p.has('wip/index.html')).toBe(false);
    expect(p.read('llms.txt')).not.toContain('/wip');
  });

  test('a project can bring its own rooms and layout', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1, '::room[callout]{label="Note" body="Mind the step."}'),
      'src/rooms/callout.ofd': '<room element="aside" requires="body"><p>{body}</p></room>',
      'src/layouts/default.html':
        '<html><body><nav aria-label="Main"><a href="/">{site-name}</a><ul>{nav-items}</ul></nav>' +
        '<main><h1>{heading}</h1>{content}</main><p>custom layout</p></body></html>',
    });
    await p.build();
    const html = p.read('index.html');
    expect(html).toContain('custom layout');
    expect(html).toContain('<aside aria-label="Note">\n<p>Mind the step.</p>\n</aside>');
  });
});

describe('a blocked build', () => {
  test('reports every invalid page, and writes nothing', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/a.md': '---\nheading: "A"\n---\n\nx\n',
      'src/pages/b.md': '---\nheading: "B"\n---\n\nx\n',
    });
    const message = await blocked(p);
    expect(message).toContain('2 page(s) cannot be built');
    expect(message).toMatch(/a\.md\] purpose is required/);
    expect(message).toMatch(/b\.md\] purpose is required/);
    expect(existsSync(join(p.root, 'dist'))).toBe(false);
  });

  test('reports every page that fails the audit, and writes nothing', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/a.md': sitePage('A', 2, 'Go [here](https://example.com).'),
      'src/pages/b.md': sitePage('B', 3, '## Two\n\n#### Four'),
    });
    const message = await blocked(p);
    expect(message).toMatch(/a\.md[\s\S]*link-text/);
    expect(message).toMatch(/b\.md[\s\S]*heading-hierarchy/);
    expect(existsSync(join(p.root, 'dist'))).toBe(false);
  });

  test('keeps the last good output intact', async () => {
    const p = project({ 'src/pages/index.md': sitePage('Home', 1, 'First version.') });
    await p.build();
    p.write('src/pages/index.md', sitePage('Home', 1, 'Second version, [click here](/x).'));
    await blocked(p);
    expect(p.read('index.html')).toContain('First version.');
  });

  test('names the file when a room is missing', async () => {
    const p = project({ 'src/pages/index.md': sitePage('Home', 1, '::room[nope]{a="b"}') });
    expect(await blocked(p)).toMatch(/index\.md\] Room "nope" not found/);
  });

  test('refuses two files that resolve to the same address', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/docs.md': sitePage('Docs', 2),
      'src/pages/docs/index.md': sitePage('Docs again', 3),
    });
    expect(await blocked(p)).toContain("two rooms can't share an address");
  });

  test('refuses a project with no pages', async () => {
    const p = project({ 'public/style.css': 'body{}' });
    expect(await blocked(p)).toContain('No pages found');
  });
});

describe('a notebook build', () => {
  const base = () => ({
    'ofd.config.js': NOTEBOOK_CONFIG,
    'src/pages/index.md': sitePage('Home', 1, '::feed[recent-by-voice]'),
    'notes/good.md': entry('good', 'tags: [care]\n'),
  });

  test('builds entries, aggregate pages and a feed', async () => {
    const p = project(base());
    const result = await p.build();

    expect(result.skipped).toBe(0);
    expect(p.read('entries/good/index.html')).toContain('<h1>Entry good</h1>');
    expect(p.read('entries/good/index.html')).toContain('href="/voices/sage"');
    for (const page of ['voices/index.html', 'voices/sage/index.html', 'tags/index.html', 'tags/care/index.html']) {
      expect(p.has(page)).toBe(true);
    }
    expect(p.read('rss.xml')).toContain('<link>https://lab.test/entries/good</link>');
    expect(p.read('index.html')).toContain('<link rel="alternate" type="application/rss+xml"');
    expect(p.read('index.html')).toContain('Recent from each voice');
    expect(p.read('index.html')).toContain('<li><a href="/voices">Voices</a></li>');
  });

  test('skips an invalid entry but builds the rest', async () => {
    const p = project({ ...base(), 'notes/bad.md': '---\ntitle: "No slug"\n---\n\nx\n' });
    const result = await p.build();
    expect(result.skipped).toBe(1);
    expect(p.has('entries/good/index.html')).toBe(true);
  });

  test('an entry that fails the audit is not written — and not linked from anywhere', async () => {
    const p = project({
      ...base(),
      'notes/rough.md': entry('rough', 'tags: [care]\n', 'Read [this](https://example.com).'),
    });
    const result = await p.build();

    expect(result.skipped).toBe(1);
    expect(p.has('entries/rough/index.html')).toBe(false);
    for (const file of ['llms.txt', 'sitemap.xml', 'rss.xml', 'voices/sage/index.html', 'tags/care/index.html', 'index.html']) {
      expect(p.read(file)).not.toContain('/entries/rough');
    }
    const report = JSON.parse(p.read('habitability.json'));
    expect(report.pages.find(pg => pg.slug === '/entries/rough')).toMatchObject({ pass: false, output: null });
  });

  test('skips a second entry that claims a slug already taken', async () => {
    const p = project({ ...base(), 'notes/twin.md': entry('good') });
    const result = await p.build();
    expect(result.skipped).toBe(1);
  });

  test('refuses an authored page at an address the build generates', async () => {
    const p = project({ ...base(), 'src/pages/voices.md': sitePage('Voices', 5) });
    expect(await blocked(p)).toContain('which the build generates itself');
  });
});

describe('rebuilding', () => {
  test('removes pages that no longer exist, and leaves foreign files alone', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/old/deep.md': sitePage('Old', 2),
    });
    await p.build();
    expect(p.has('old/deep/index.html')).toBe(true);

    writeFileSync(join(p.root, 'dist', 'CNAME'), 'lab.test');
    p.remove('src/pages/old/deep.md');
    await p.build();

    expect(p.has('old/deep/index.html')).toBe(false);
    expect(p.has('old')).toBe(false); // emptied directories are tidied away
    expect(p.has('index.html')).toBe(true);
    expect(p.has('CNAME')).toBe(true);
  });

  test('removes an entry that has stopped passing the audit', async () => {
    const p = project({
      'ofd.config.js': NOTEBOOK_CONFIG,
      'src/pages/index.md': sitePage('Home', 1),
      'notes/a.md': entry('a'),
      'notes/b.md': entry('b'),
    });
    await p.build();
    expect(p.has('entries/b/index.html')).toBe(true);

    p.write('notes/b.md', entry('b', '', 'Now with a [link](https://example.com).'));
    await p.build();
    expect(p.has('entries/b/index.html')).toBe(false);
    expect(p.has('entries/a/index.html')).toBe(true);
  });
});

describe('auditing built output', () => {
  test('a fresh build passes its own audit', async () => {
    const p = project({
      'ofd.config.js': NOTEBOOK_CONFIG,
      'src/pages/index.md': sitePage('Home', 1),
      'notes/t.md': '---\nslug: t\ntitle: "T"\ntype: trace\nauthor: Sage\npublished_at: 2026-01-01\ntags: [night]\n---\n\nSee [this](https://example.com).\n',
    });
    await p.build();

    const results = auditDist(join(p.root, 'dist'));
    expect(results.length).toBeGreaterThan(3);
    expect(results.every(r => r.pass)).toBe(true);
    // The trace keeps its relaxed tier, read back from habitability.json.
    expect(results.find(r => r.filePath === 'entries/t/index.html').tier).toBe('B');
  });

  test('catches a page that was damaged after the build', async () => {
    const p = project({ 'src/pages/index.md': sitePage('Home', 1) });
    await p.build();
    writeFileSync(join(p.root, 'dist', 'index.html'), '<html><body><p>Gutted.</p></body></html>');
    expect(auditDist(join(p.root, 'dist')).every(r => r.pass)).toBe(false);
  });
});
