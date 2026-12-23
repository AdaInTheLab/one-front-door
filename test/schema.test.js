import { describe, expect, test } from 'bun:test';
import {
  validateFrontmatter, requireValidFrontmatter, validateNotebookFrontmatter
} from '../src/lib/schema.js';

const page = {
  purpose: 'Explain the thing.',
  position: 'Docs > Thing',
  heading: 'Thing',
  nav: { label: 'Thing', order: 1 },
};

describe('site frontmatter', () => {
  test('accepts a complete page', () => {
    expect(validateFrontmatter(page, 'a.md')).toEqual({ valid: true, errors: [] });
  });

  test('reports every missing field at once', () => {
    const { valid, errors } = validateFrontmatter({}, 'a.md');
    expect(valid).toBe(false);
    expect(errors).toHaveLength(4); // purpose, position, heading, nav
    expect(errors.every(e => e.startsWith('[a.md]'))).toBe(true);
  });

  test('rejects a purpose that runs to a paragraph', () => {
    const { errors } = validateFrontmatter({ ...page, purpose: 'x'.repeat(301) }, 'a.md');
    expect(errors.join()).toMatch(/one sentence/);
  });

  test('requires nav.order to be a number', () => {
    const { errors } = validateFrontmatter({ ...page, nav: { label: 'T', order: '1' } }, 'a.md');
    expect(errors.join()).toMatch(/nav\.order must be a number/);
  });

  test('checks the type of optional fields when present', () => {
    expect(validateFrontmatter({ ...page, draft: false, description: 'ok' }, 'a.md').valid).toBe(true);
    const { errors } = validateFrontmatter({ ...page, draft: 'true' }, 'a.md');
    expect(errors.join()).toMatch(/draft must be true or false/);
  });

  test('requireValidFrontmatter throws with all errors collected', () => {
    expect(() => requireValidFrontmatter({}, 'a.md')).toThrow(/purpose is required[\s\S]*heading is required/);
  });
});

describe('notebook frontmatter', () => {
  const entry = { slug: 'first-light', title: 'First Light', type: 'note', author: 'Sage' };

  test('accepts a complete entry', () => {
    expect(validateNotebookFrontmatter(entry, 'e.md').valid).toBe(true);
  });

  test('accepts the legacy vocabulary: id, category, heading, published', () => {
    const { valid, data } = validateNotebookFrontmatter(
      { id: 'old-one', heading: 'Old One', category: 'labnote', author: ['Ada'], published: '2025-01-01' },
      'e.md'
    );
    expect(valid).toBe(true);
    expect(data).toMatchObject({
      slug: 'old-one', title: 'Old One', type: 'labnote', published_at: '2025-01-01',
    });
  });

  test('derives a missing title from the body, skipping code fences', () => {
    const body = '```\n# not this\n```\n\n# The Real One\n\ntext';
    const { data } = validateNotebookFrontmatter({ slug: 's', type: 'note', author: 'A' }, 'e.md', body);
    expect(data.title).toBe('The Real One');
  });

  test('requires slug, title, type and author', () => {
    const { errors } = validateNotebookFrontmatter({}, 'e.md');
    expect(errors.join('\n')).toMatch(/slug is required[\s\S]*title is required[\s\S]*type is required[\s\S]*author is required/);
  });

  test('rejects an unknown type', () => {
    const { errors } = validateNotebookFrontmatter({ ...entry, type: 'poem' }, 'e.md');
    expect(errors.join()).toMatch(/type "poem" is not recognized/);
  });

  test('rejects slugs that could escape dist/ or need URL escaping', () => {
    for (const slug of ['../outside', 'a/../../b', '/rooted', 'trailing/', 'has space', 'q?x=1', 'a\\b']) {
      expect(validateNotebookFrontmatter({ ...entry, slug }, 'e.md').valid).toBe(false);
    }
  });

  test('accepts nested and numeric slugs', () => {
    expect(validateNotebookFrontmatter({ ...entry, slug: '2026/first-light' }, 'e.md').valid).toBe(true);
    expect(validateNotebookFrontmatter({ ...entry, slug: 42 }, 'e.md').data.slug).toBe('42');
  });
});
