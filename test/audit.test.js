import { describe, expect, test } from 'bun:test';
import { auditHTML, formatAuditReport } from '../src/lib/audit.js';

// A minimal page that passes every check. Tests swap the <main> content.
const pageWith = (main) => `<!DOCTYPE html>
<html lang="en"><body>
<header><nav aria-label="Primary navigation"><a href="/">Home</a></nav></header>
<main id="main"><h1>Room</h1>
${main}
</main>
</body></html>`;

const check = (html, name, frontmatter = {}) =>
  auditHTML(html, frontmatter, 'test.md').checks.find(c => c.name === name);

describe('a habitable page', () => {
  test('passes with a perfect score at Tier A', () => {
    const result = auditHTML(pageWith('<p>Welcome.</p>'), {}, 'test.md');
    expect(result).toMatchObject({ pass: true, score: 100, tier: 'A', total: 11, passed: 11 });
  });
});

describe('structure', () => {
  test('a page with no semantic elements fails', () => {
    expect(check('<h1>x</h1><p>hi</p>', 'semantic-structure').pass).toBe(false);
  });

  test('a section needs a label that says something', () => {
    expect(check(pageWith('<section><p>x</p></section>'), 'section-labels').pass).toBe(false);
    expect(check(pageWith('<section aria-label=""><p>x</p></section>'), 'section-labels').pass).toBe(false);
    expect(check(pageWith('<section aria-label="Notes"><p>x</p></section>'), 'section-labels').pass).toBe(true);
    expect(check(pageWith('<section id="a" aria-labelledby="a-h"><h2 id="a-h">A</h2></section>'), 'section-labels').pass).toBe(true);
  });

  test('heading levels cannot be skipped', () => {
    expect(check(pageWith('<h2>a</h2><h4>b</h4>'), 'heading-hierarchy').pass).toBe(false);
    expect(check(pageWith('<h2>a</h2><h3>b</h3><h2>c</h2>'), 'heading-hierarchy').pass).toBe(true);
  });

  test('a bare div is a warning, not a blocker', () => {
    const result = auditHTML(pageWith('<div><p>x</p></div>'), {}, 'test.md');
    expect(result.checks.find(c => c.name === 'no-bare-div')).toMatchObject({ pass: false, severity: 'warning' });
    expect(result.pass).toBe(true);
    expect(check(pageWith('<div role="group"><p>x</p></div>'), 'no-bare-div').pass).toBe(true);
  });

  test('exactly one h1, at most one main', () => {
    expect(check(pageWith('<h1>again</h1>'), 'single-h1').pass).toBe(false);
    expect(check('<nav><a href="/">x</a></nav><p>no heading</p>', 'single-h1').pass).toBe(false);
    expect(check(pageWith('<main>inner</main>'), 'single-main').pass).toBe(false);
  });

  test('navigation must exist and contain links', () => {
    expect(check('<main><h1>x</h1></main>', 'navigation').pass).toBe(false);
    expect(check('<nav></nav><main><h1>x</h1></main>', 'navigation').pass).toBe(false);
  });

  test('inline styles are a warning', () => {
    expect(check(pageWith('<p style="color:red">x</p>'), 'no-inline-styles'))
      .toMatchObject({ pass: false, severity: 'warning' });
  });
});

describe('link text', () => {
  const links = (html) => check(pageWith(html), 'link-text');

  test('descriptive links pass', () => {
    expect(links('<a href="/docs">Read the documentation</a>').pass).toBe(true);
    expect(links('<a href="/x">Start here, with the basics</a>').pass).toBe(true);
  });

  test('mystery-meat links fail, whatever their case or punctuation', () => {
    for (const text of ['click here', 'Here', 'Learn more', 'read more »', 'this.', ' link ']) {
      expect(links(`<a href="/x">${text}</a>`).pass).toBe(false);
    }
  });

  test('markup inside the link does not hide the problem', () => {
    expect(links('<a href="/x"><strong>here</strong></a>').pass).toBe(false);
  });

  test("OFD's external-link mark does not hide the problem", () => {
    const html = '<a href="https://example.com" rel="noopener noreferrer" target="_blank">click here ' +
      '<span class="external" role="img" aria-label="(external link)">↗</span></a>';
    const result = links(html);
    expect(result.pass).toBe(false);
    expect(result.message).toContain('"click here"');
  });

  test('a link needs some name: text, image alt, or aria-label', () => {
    expect(links('<a href="/x"></a>').pass).toBe(false);
    expect(links('<a href="/x"><img src="a.png" alt="The lab at night"></a>').pass).toBe(true);
    expect(links('<a href="/x" aria-label="Open the menu"><svg></svg></a>').pass).toBe(true);
  });

  test('a named anchor without href is not a link', () => {
    expect(links('<a id="top"></a>').pass).toBe(true);
  });
});

describe('images', () => {
  test('alt text must be present and meaningful', () => {
    expect(check(pageWith('<img src="a.png">'), 'image-alt').pass).toBe(false);
    expect(check(pageWith('<img src="a.png" alt="">'), 'image-alt').pass).toBe(false);
    expect(check(pageWith('<img src="a.png" alt="Image">'), 'image-alt').pass).toBe(false);
    expect(check(pageWith('<img src="a.png" alt="Sage at the whiteboard">'), 'image-alt').pass).toBe(true);
  });
});

describe('Tier B (traces)', () => {
  const trace = { type: 'trace', published_at: '2026-01-01', tags: ['night'] };

  test('a rough link is a warning rather than a blocker', () => {
    const result = auditHTML(pageWith('<a href="/x">here</a>'), trace, 'trace.md');
    expect(result.tier).toBe('B');
    expect(result.checks.find(c => c.name === 'link-text')).toMatchObject({ pass: false, severity: 'warning' });
    expect(result.pass).toBe(true);
  });

  test('a trace must be timestamped, and should be tagged', () => {
    const result = auditHTML(pageWith('<p>x</p>'), { type: 'trace' }, 'trace.md');
    expect(result.pass).toBe(false);
    expect(result.checks.find(c => c.name === 'trace-timestamped')).toMatchObject({ pass: false, severity: 'error' });
    expect(result.checks.find(c => c.name === 'trace-tagged')).toMatchObject({ pass: false, severity: 'warning' });
  });

  test('htmlOnly skips the frontmatter checks but keeps the tier', () => {
    const result = auditHTML(pageWith('<a href="/x">here</a>'), { type: 'trace' }, 'trace.html', { htmlOnly: true });
    expect(result).toMatchObject({ tier: 'B', total: 11, pass: true });
  });
});

describe('formatAuditReport', () => {
  const good = auditHTML(pageWith('<p>x</p>'), {}, 'good.md');
  const bad = auditHTML(pageWith('<a href="/x">here</a>'), {}, 'bad.md');

  test('lists every check by default', () => {
    const report = formatAuditReport([good]);
    expect(report).toContain('✓ good.md — 100%');
    expect(report).toContain('All pages are habitable.');
  });

  test('problemsOnly leaves clean pages out', () => {
    const report = formatAuditReport([good, bad], { problemsOnly: true });
    expect(report).not.toContain('good.md');
    expect(report).toContain('✗ bad.md');
    expect(report).toContain('✗ link-text');
    expect(report).toContain('Build blocked');
  });
});

describe('form controls', () => {
  const form = (inner) => pageWith(`<form action="/go" method="post">${inner}</form>`);
  const labels = (inner) => check(form(inner), 'form-labels');

  test('a page with no form passes', () => {
    expect(labels('')).toMatchObject({ pass: true, message: 'No form controls to audit.' });
  });

  test('a field needs a label — and the report names the field', () => {
    const result = labels('<input type="text" name="visitor"><select name="item"><option>Lamp</option></select><button type="submit">Send</button>');
    expect(result.pass).toBe(false);
    expect(result.severity).toBe('error');
    expect(result.message).toContain('2 form control(s) with no label');
    expect(result.message).toContain('<input name="visitor">');
    expect(result.message).toContain('<select name="item">');
  });

  test('label for, a wrapping label, and aria-label all count', () => {
    expect(labels('<label for="n">Your name</label><input id="n" name="n">').pass).toBe(true);
    expect(labels('<label>Your name <input name="n"></label>').pass).toBe(true);
    expect(labels('<input name="q" aria-label="Search the site">').pass).toBe(true);
    expect(labels('<p id="hint">Your name</p><textarea name="n" aria-labelledby="hint"></textarea>').pass).toBe(true);
  });

  test('a label that points elsewhere, or says nothing, does not count', () => {
    expect(labels('<label for="other">Your name</label><input id="n" name="n">').pass).toBe(false);
    expect(labels('<label for="n"></label><input id="n" name="n">').pass).toBe(false);
    expect(labels('<input name="n" placeholder="Your name" title="Your name">').pass).toBe(false);
  });

  test('a button needs a name; hidden and submit inputs do not need a label', () => {
    expect(labels('<button type="submit"></button>').pass).toBe(false);
    expect(labels('<button type="submit"><img src="/go.svg" alt="Send"></button>').pass).toBe(true);
    expect(labels('<button type="submit" aria-label="Send"></button>').pass).toBe(true);
    expect(labels('<input type="hidden" name="token" value="x"><input type="submit" value="Send">').pass).toBe(true);
  });

  test('a commented-out field is not audited', () => {
    expect(labels('<!-- <input name="later"> -->').pass).toBe(true);
  });
});

describe('reports that say what to change', () => {
  test('image-alt names the image', () => {
    const result = check(pageWith('<img src="/photos/bench.jpg"><img src="/ok.jpg" alt="Volunteers at the bench">'), 'image-alt');
    expect(result.pass).toBe(false);
    expect(result.message).toContain('<img src="/photos/bench.jpg">');
    expect(result.message).not.toContain('/ok.jpg');
  });
});
