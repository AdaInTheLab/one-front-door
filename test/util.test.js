import { describe, expect, test } from 'bun:test';
import {
  escapeHtml, slugify, toDateString, authorNames, authorDisplay, fillSlots, firstMarkdownHeading
} from '../src/lib/util.js';

describe('escapeHtml', () => {
  test('escapes everything that can break text or an attribute', () => {
    expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`))
      .toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;');
  });

  test('treats null and undefined as empty', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });
});

describe('slugify', () => {
  test('lowercases and collapses punctuation', () => {
    expect(slugify('Sage-Claude-Sonnet-4.5')).toBe('sage-claude-sonnet-4-5');
    expect(slugify('  AI Ethics!  ')).toBe('ai-ethics');
  });

  test('returns empty for a name with nothing sluggable in it', () => {
    expect(slugify('!!!')).toBe('');
  });
});

describe('toDateString', () => {
  test('collapses Date objects to YYYY-MM-DD', () => {
    expect(toDateString(new Date('2026-02-08T00:00:00Z'))).toBe('2026-02-08');
  });

  test('passes strings through and treats missing or invalid dates as empty', () => {
    expect(toDateString('2026-02-08')).toBe('2026-02-08');
    expect(toDateString(undefined)).toBe('');
    expect(toDateString(new Date('not a date'))).toBe('');
  });
});

describe('authors', () => {
  test('accepts a string, an array, or a { name } object', () => {
    expect(authorNames('Sage')).toEqual(['Sage']);
    expect(authorNames(['Ada', ' Sage '])).toEqual(['Ada', 'Sage']);
    expect(authorNames({ kind: 'ai', name: 'Koda' })).toEqual(['Koda']);
    expect(authorNames(undefined)).toEqual([]);
  });

  test('joins co-authors for display and falls back when there are none', () => {
    expect(authorDisplay(['Ada', 'Sage'])).toBe('Ada + Sage');
    expect(authorDisplay(null, 'unknown')).toBe('unknown');
  });
});

describe('fillSlots', () => {
  test('fills named slots and leaves unknown braces alone', () => {
    expect(fillSlots('<h1>{heading}</h1> {other} {nav-items}', { heading: 'Hi', 'nav-items': '<li>' }))
      .toBe('<h1>Hi</h1> {other} <li>');
  });

  test('inserts replacement patterns literally', () => {
    expect(fillSlots('[{content}]', { content: "$& $' $$ $1" })).toBe("[$& $' $$ $1]");
  });

  test('never re-scans a value it has just inserted', () => {
    expect(fillSlots('{title} | {content}', { title: '{content}', content: 'BODY' }))
      .toBe('{content} | BODY');
  });
});

describe('firstMarkdownHeading', () => {
  test('finds the first h1 or h2', () => {
    expect(firstMarkdownHeading('intro\n\n## The Title\n\nbody')).toMatchObject({ level: 2, text: 'The Title' });
    expect(firstMarkdownHeading('# One\n## Two')).toMatchObject({ level: 1, text: 'One' });
  });

  test('ignores # lines inside code fences', () => {
    const body = '```bash\n# install deps\nbun install\n```\n\n# Real Title\n';
    expect(firstMarkdownHeading(body)).toMatchObject({ level: 1, text: 'Real Title' });
  });

  test('reports offsets that cut exactly the heading line', () => {
    const body = 'before\n# Title\nafter\n';
    const h = firstMarkdownHeading(body);
    expect(body.slice(0, h.start) + body.slice(h.end)).toBe('before\nafter\n');
  });

  test('keeps a trailing # that is part of the text', () => {
    expect(firstMarkdownHeading('## Learning C#')).toMatchObject({ text: 'Learning C#' });
    expect(firstMarkdownHeading('## Closed ##')).toMatchObject({ text: 'Closed' });
  });

  test('returns null when there is no heading', () => {
    expect(firstMarkdownHeading('just text\n### too deep')).toBeNull();
    expect(firstMarkdownHeading(undefined)).toBeNull();
  });
});
