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

  test('the published report names sources relative to the project, not the machine', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/docs/index.md': sitePage('Docs', 2),
    });
    await p.build();

    const raw = p.read('habitability.json');
    const report = JSON.parse(raw);
    expect(report.pages.map(pg => pg.file).sort()).toEqual(['src/pages/docs/index.md', 'src/pages/index.md']);
    // Nothing in the report gives away where the project lives on disk.
    expect(raw).not.toContain(p.root);
    expect(raw).not.toContain(JSON.stringify(p.root).slice(1, -1));
  });

  test('content kept outside the project is named by its folder, not by the way there', async () => {
    // A notebook whose entries live in a sibling folder, as a content repository would.
    const content = mkdtempSync(join(tmpdir(), 'ofd-content-'));
    projects.push(content);
    mkdirSync(join(content, 'notes'), { recursive: true });
    writeFileSync(join(content, 'notes', 'first.md'), entry('first'));
    const p = project({
      'ofd.config.js': `export default {
  siteName: 'Test Lab',
  siteUrl: 'https://lab.test/',
  contentRoots: [
    { path: 'src/pages', mode: 'site' },
    { path: ${JSON.stringify(join(content, 'notes'))}, mode: 'notebook' },
  ],
};
`,
      'src/pages/index.md': sitePage('Home', 1),
    });
    await p.build();

    const raw = p.read('habitability.json');
    const files = JSON.parse(raw).pages.map(pg => pg.file).filter(Boolean);
    expect(files).toContain('src/pages/index.md');
    expect(files).toContain('notes/first.md');
    expect(files.some(f => f.includes('..'))).toBe(false);
    expect(raw).not.toContain(JSON.stringify(content).slice(1, -1));
  });

  test('outDir builds the project somewhere else and leaves dist/ alone', async () => {
    const p = project({ 'src/pages/index.md': sitePage('Home', 1), 'public/style.css': 'body{}' });
    await p.build();
    p.write('src/pages/index.md', sitePage('Changed', 1));

    const elsewhere = mkdtempSync(join(tmpdir(), 'ofd-out-'));
    projects.push(elsewhere);
    const result = await build({ projectRoot: p.root, outDir: elsewhere, quiet: true });

    expect(result.dist).toBe(elsewhere);
    expect(readFileSync(join(elsewhere, 'index.html'), 'utf-8')).toContain('<h1>Changed</h1>');
    expect(existsSync(join(elsewhere, 'style.css'))).toBe(true);
    expect(existsSync(join(elsewhere, 'llms.txt'))).toBe(true);
    // The project's own dist/ still holds the earlier build.
    expect(p.read('index.html')).toContain('<h1>Home</h1>');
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

describe('pages beneath other pages', () => {
  const child = (heading, order, parent, body) =>
    sitePage(heading, order, body, `  parent: ${parent}\n`);
  const tree = () => project({
    'src/pages/index.md': sitePage('Home', 1),
    'src/pages/fix/index.md': sitePage('What we fix', 2),
    'src/pages/fix/lamps.md': child('Lamps', 1, '/fix'),
    'src/pages/fix/bulbs.md': child('Bulbs', 2, '/fix/lamps/'),
    'src/pages/visit.md': sitePage('Find us', 3),
  });

  test('a page with a parent leaves the primary nav and gains a breadcrumb', async () => {
    const p = tree();
    await p.build();
    const lamps = p.read('fix/lamps/index.html');
    const nav = lamps.slice(lamps.indexOf('<nav aria-label="Primary'), lamps.indexOf('</nav>'));

    expect(nav).not.toContain('/fix/lamps');
    expect(nav).toContain('<a href="/visit">Find us</a>');
    expect(lamps).toContain('<nav class="breadcrumbs" aria-label="Breadcrumb">');
    expect(lamps).toContain('<li><a href="/">Home</a></li>');
    expect(lamps).toContain('<li><a href="/fix">What we fix</a></li>');
    expect(lamps).toContain('<li aria-current="page">Lamps</li>');
  });

  test('only one nav link says "current page"; the section says "true"', async () => {
    const p = tree();
    await p.build();
    const lamps = p.read('fix/lamps/index.html');
    const nav = lamps.slice(lamps.indexOf('<nav aria-label="Primary'), lamps.indexOf('</nav>'));
    expect(nav).toContain('<a href="/fix" aria-current="true">What we fix</a>');
    expect(nav).not.toContain('aria-current="page"');

    const section = p.read('fix/index.html');
    expect(section).toContain('<a href="/fix" aria-current="page">What we fix</a>');
    expect(section).not.toContain('class="breadcrumbs"');
  });

  test('breadcrumbs follow the chain of parents, however deep', async () => {
    const p = tree();
    await p.build();
    const bulbs = p.read('fix/bulbs/index.html');
    const crumbs = bulbs.slice(bulbs.indexOf('<nav class="breadcrumbs"'));
    expect(crumbs.indexOf('/fix"')).toBeLessThan(crumbs.indexOf('/fix/lamps"'));
    expect(crumbs).toContain('<li aria-current="page">Bulbs</li>');
  });

  test('llms.txt lists children under their parent', async () => {
    const p = tree();
    await p.build();
    const map = p.read('llms.txt');
    expect(map).toContain('- /fix — What we fix. The What we fix room.\n  - /fix/lamps — Lamps. The Lamps room.\n    - /fix/bulbs — Bulbs.');
    expect(map).toContain('\n- /visit — Find us.');
  });

  test('a parent that does not exist blocks the build and names the page', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/fix.md': sitePage('What we fix', 2),
      'src/pages/lamps.md': child('Lamps', 3, '/what-we-fix'),
    });
    const message = await blocked(p);
    expect(message).toContain('lamps.md');
    expect(message).toContain('nav.parent is "/what-we-fix", but no page lives there');
    expect(message).toContain('/fix');
    expect(p.has('index.html')).toBe(false);
  });

  test('a page cannot be its own ancestor', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/a.md': child('A', 2, '/b'),
      'src/pages/b.md': child('B', 3, '/a'),
    });
    expect(await blocked(p)).toContain('goes in a circle');
  });

  test('nav.parent has to look like an address', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/lamps.md': child('Lamps', 2, '"What we fix"'),
    });
    expect(await blocked(p)).toContain('nav.parent must be the address of the page above this one');
  });

  test('a hidden page is built but stays out of the nav', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/thanks.md': sitePage('Thank you', 2, 'Done.', '  hidden: true\n'),
    });
    await p.build();
    expect(p.has('thanks/index.html')).toBe(true);
    expect(p.read('index.html')).not.toContain('href="/thanks"');
    expect(p.read('sitemap.xml')).toContain('/thanks');
  });
});

describe('the not-found page', () => {
  test('is written to 404.html and is not a destination', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1),
      'src/pages/404.md': sitePage('Page not found', 99, 'Try the [front door](/).'),
    });
    const result = await p.build();
    expect(result.written).toBe(2);
    expect(p.has('404.html')).toBe(true);
    expect(p.has('404/index.html')).toBe(false);
    expect(p.read('404.html')).toContain('<h1>Page not found</h1>');
    expect(p.read('index.html')).not.toContain('href="/404"');
    expect(p.read('sitemap.xml')).not.toContain('404');
    expect(p.read('llms.txt')).not.toContain('/404');
    const report = JSON.parse(p.read('habitability.json'));
    expect(report.pages.find(x => x.slug === '/404').output).toBe('404.html');
  });
});

describe('site data', () => {
  const CONFIG = `export default {
    siteName: 'Test Café',
    data: {
      next: { date: 'Saturday 16 January', iso: '2027-01-16T10:00:00+00:00' },
      venue: { name: 'Hall & Garden', place: { '@type': 'Place', name: 'Hall & Garden' } },
      sessions: [{ date: '16 January' }, { date: '6 February' }],
    },
  };\n`;

  test('one fact reaches the body, the head and the JSON-LD', async () => {
    const p = project({
      'ofd.config.js': CONFIG,
      'src/rooms/session.ofd': '<room element="li" requires="date">\n{date}\n</room>',
      'src/pages/index.md':
        `---\npurpose: "Next session: ::data[next.date]."\nposition: "Root"\nheading: "Home"\nnav:\n  label: "Home"\n  order: 1\n` +
        `schema: Event\njsonld:\n  startDate: "::data[next.iso]"\n  location: "::data[venue.place]"\n---\n\n` +
        `We meet on **::data[next.date]** at ::data[venue.name].\n\n<ul>\n::room[session]{each="sessions"}\n</ul>\n\nIn code it stays: \`::data[next.date]\`\n`,
    });
    await p.build();
    const html = p.read('index.html');

    expect(html).toContain('<strong>Saturday 16 January</strong> at Hall &amp; Garden');
    expect(html).toContain('<meta name="description" content="Next session: Saturday 16 January.">');
    expect(html.match(/<li>/g).length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('<code>::data[next.date]</code>');

    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    expect(jsonLd).toMatchObject({
      '@type': 'Event',
      startDate: '2027-01-16T10:00:00+00:00',
      location: { '@type': 'Place', name: 'Hall & Garden' },
    });
    expect(p.read('llms.txt')).toContain('Next session: Saturday 16 January.');
  });

  test('a token that points at nothing blocks the build and names the page', async () => {
    const p = project({
      'ofd.config.js': CONFIG,
      'src/pages/index.md': sitePage('Home', 1, 'We meet on ::data[next.day].'),
    });
    const message = await blocked(p);
    expect(message).toContain('index.md');
    expect(message).toContain('::data[next.day] points at nothing');
    expect(message).toContain('next.date');
  });

  test('`data` has to be an object', async () => {
    const p = project({
      'ofd.config.js': `export default { data: ['a'] };\n`,
      'src/pages/index.md': sitePage('Home', 1),
    });
    expect(await blocked(p)).toContain('`data` in');
  });

  test('notebook entries are not read for tokens', async () => {
    const p = project({
      'ofd.config.js': NOTEBOOK_CONFIG,
      'src/pages/index.md': sitePage('Home', 1),
      'notes/a.md': entry('a', '', 'Someone wrote ::data[anything] in a note.'),
    });
    const result = await p.build();
    expect(result.skipped).toBe(0);
    expect(p.read('entries/a/index.html')).toContain('::data[anything]');
  });
});

describe('links that lead nowhere', () => {
  test('are reported, with the page they are on — but do not block the build', async () => {
    const p = project({
      'src/pages/index.md': sitePage('Home', 1, 'See [the lamps page](/lamps), [the map](/map.pdf#p2) and [the docs](/docs).'),
      'src/pages/docs.md': sitePage('Docs', 2, 'Back to the [front door](/). Elsewhere: [example](https://example.org/x).'),
      'public/map.pdf': '%PDF',
    });
    const result = await p.build();
    const targets = result.brokenLinks.map(b => b.target);
    expect(targets).toContain('/lamps');
    expect(targets).not.toContain('/docs');
    expect(targets).not.toContain('/map.pdf');
    expect(result.brokenLinks.find(b => b.target === '/lamps').pages).toEqual(['/']);
    expect(p.has('index.html')).toBe(true);
  });
});
