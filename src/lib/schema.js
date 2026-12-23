/**
 * One Front Door — Frontmatter Schema Validator
 *
 * Every page must declare what room it is before it gets to exist.
 * The build fails without these. That's the point.
 *
 * Two content modes supported as of v0.2:
 *
 *   site mode (default, OFD v0.1 behavior):
 *     Hand-authored rooms. Required: purpose, position, heading, nav.
 *     Navigation is declared per page.
 *
 *   notebook mode (v0.2, for corpus/collection sites like HPL):
 *     Authored entries with attribution. Required: slug, title, type, author.
 *     Navigation is computed from aggregation, not declared.
 *     Accepts HPL's historical frontmatter vocabulary with graceful fallbacks.
 */

import { firstMarkdownHeading } from './util.js';

const REQUIRED_FIELDS = {
  purpose: {
    type: 'string',
    description: 'What is this room for? One sentence.',
    validate: (val) => {
      if (typeof val !== 'string' || val.trim().length === 0) {
        return 'purpose is required — every room must answer "what is this place for?"';
      }
      if (val.trim().length > 300) {
        return 'purpose should be one sentence, not a paragraph. Say it plainly.';
      }
      return null;
    }
  },
  position: {
    type: 'string',
    description: 'Where does this sit in the building?',
    validate: (val) => {
      if (typeof val !== 'string' || val.trim().length === 0) {
        return 'position is required — a room with no address can\'t be found.';
      }
      return null;
    }
  },
  heading: {
    type: 'string',
    description: 'The primary heading for the page.',
    validate: (val) => {
      if (typeof val !== 'string' || val.trim().length === 0) {
        return 'heading is required — the room needs a name on the door.';
      }
      return null;
    }
  }
};

const NAV_FIELDS = {
  label: {
    type: 'string',
    description: 'What the nav link says.',
    validate: (val) => {
      if (typeof val !== 'string' || val.trim().length === 0) {
        return 'nav.label is required — a door without a sign is a mystery-meat link.';
      }
      return null;
    }
  },
  order: {
    type: 'number',
    description: 'Position in the building.',
    validate: (val) => {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return 'nav.order must be a number — the building needs a floor plan.';
      }
      return null;
    }
  }
};

// Optional nav fields. `parent` places a page beneath another one: it leaves
// the primary navigation and gets a breadcrumb instead. `hidden` keeps a page
// out of the primary navigation without giving it a parent — for pages a
// visitor is sent to rather than browses to.
const OPTIONAL_NAV_FIELDS = {
  parent: (val) =>
    typeof val === 'string' && /^\/(?!\/)/.test(val.trim())
      ? null
      : `nav.parent must be the address of the page above this one, starting with "/" (for example "/guides") — got ${JSON.stringify(val)}.`,
  hidden: (val) =>
    typeof val === 'boolean'
      ? null
      : `nav.hidden must be true or false — got ${JSON.stringify(val)}.`,
};

// Optional fields don't have to be present — but when they are, they have
// to be the right shape. `draft: "true"` (a string) would otherwise be
// silently ignored and publish a page its author meant to hold back.
const OPTIONAL_FIELDS = {
  description: { type: 'string' },
  voice: { type: 'string' },
  schema: { type: 'string' },
  draft: { type: 'boolean' },
};

/**
 * Validate a page's frontmatter against the OFD schema.
 * Returns { valid: boolean, errors: string[] }
 */
export function validateFrontmatter(data, filePath) {
  const errors = [];
  const context = filePath || 'unknown file';

  // Check required fields
  for (const [key, field] of Object.entries(REQUIRED_FIELDS)) {
    const error = field.validate(data[key]);
    if (error) {
      errors.push(`[${context}] ${error}`);
    }
  }

  // Check nav (required)
  if (!data.nav || typeof data.nav !== 'object') {
    errors.push(`[${context}] nav is required — a room not in the navigation doesn't exist in the building.`);
  } else {
    for (const [key, field] of Object.entries(NAV_FIELDS)) {
      const error = field.validate(data.nav[key]);
      if (error) {
        errors.push(`[${context}] ${error}`);
      }
    }
    for (const [key, validate] of Object.entries(OPTIONAL_NAV_FIELDS)) {
      const val = data.nav[key];
      if (val === undefined || val === null) continue;
      const error = validate(val);
      if (error) {
        errors.push(`[${context}] ${error}`);
      }
    }
  }

  // Check optional fields, when present
  for (const [key, field] of Object.entries(OPTIONAL_FIELDS)) {
    const val = data[key];
    if (val === undefined || val === null) continue;
    if (typeof val !== field.type) {
      const expected = field.type === 'boolean' ? 'true or false' : `a ${field.type}`;
      errors.push(`[${context}] ${key} must be ${expected} — got ${JSON.stringify(val)}.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Parse and validate frontmatter, returning the validated data
 * or throwing with all errors collected.
 */
export function requireValidFrontmatter(data, filePath) {
  const result = validateFrontmatter(data, filePath);
  if (!result.valid) {
    const msg = `\nHabitability failure — page cannot be built:\n\n${result.errors.map(e => `  ✗ ${e}`).join('\n')}\n`;
    throw new Error(msg);
  }
  return data;
}

// ─── Notebook Mode ─────────────────────────────────────────────────────────

/**
 * Content types recognized in notebook mode. Mirrors Luna's content model
 * from the HPL molt design doc: trace → note → myth/manifesto, plus `link`
 * for external-canonical pointer cards.
 */
const NOTEBOOK_TYPES = new Set([
  'trace',       // raw heartbeat/log/drop — process-near, unshaped
  'note',        // shaped field note — considered, audited
  'myth',        // lore / speculative / poetic
  'manifesto',   // explicit thesis or stance
  'link',        // pointer card for externally-canonical content

  // Legacy types from pre-molt HPL content. Still accepted so we don't
  // have to normalize every older file in a single pass.
  'labnote',     // legacy → notebook-mode treats as 'note'
  'paper',       // legacy → treats as 'note' or 'manifesto' per context
  'memo',        // legacy → treats as 'note'
  'lore',        // legacy → treats as 'myth'
  'tail',        // Iron Kitsune register — myth-shaped
]);

const NOTEBOOK_REQUIRED = {
  title: {
    validate: (val) => {
      if (typeof val !== 'string' || val.trim().length === 0) {
        return 'title is required — every entry needs a name on the door.';
      }
      return null;
    }
  },
  type: {
    validate: (val) => {
      if (typeof val !== 'string' || val.trim().length === 0) {
        return `type is required — one of: ${[...NOTEBOOK_TYPES].join(', ')}.`;
      }
      if (!NOTEBOOK_TYPES.has(val)) {
        return `type "${val}" is not recognized. Allowed: ${[...NOTEBOOK_TYPES].join(', ')}.`;
      }
      return null;
    }
  },
};

/**
 * Extract a title from the first markdown heading in a body, if present.
 * Handles "# Title" and "## Title" as the file's primary heading for legacy
 * content that declared the title in the body rather than in frontmatter.
 */
function deriveTitleFromBody(body) {
  const heading = firstMarkdownHeading(body);
  return heading ? heading.text : null;
}

/**
 * A notebook slug becomes part of a URL and of a path under dist/. It may
 * contain slashes (nested paths), but must not be able to climb out of the
 * output directory or need escaping in a URL.
 */
function slugProblem(slug) {
  const s = String(slug);
  if (s.trim() !== s || /\s/.test(s)) return 'contains whitespace';
  if (/[\\<>"'?#%]/.test(s)) return 'contains characters that are unsafe in a URL path';
  if (s.startsWith('/') || s.endsWith('/')) return 'must not start or end with a slash';
  if (s.split('/').some(part => part === '' || part === '.' || part === '..')) {
    return 'contains an empty or relative path segment';
  }
  return null;
}

/**
 * Validate notebook-mode frontmatter. Accepts HPL's historical vocabulary:
 *   - slug | id             (either works, slug preferred)
 *   - published_at | published  (either works)
 *   - type | category       (either works)
 *   - title | heading       (either works, body's first heading is a final fallback)
 *   - author                (required — may be string or array)
 *
 * @param {object} data - parsed frontmatter
 * @param {string} filePath - used for error messages
 * @param {string} [body] - raw markdown body, used as a title-of-last-resort
 */
export function validateNotebookFrontmatter(data, filePath, body) {
  const errors = [];
  const context = filePath || 'unknown file';
  const normalized = { ...data };

  // Title: accept `heading` as fallback, then the body's first heading.
  if (!normalized.title && normalized.heading) normalized.title = normalized.heading;
  if (!normalized.title && body) {
    const derived = deriveTitleFromBody(body);
    if (derived) normalized.title = derived;
  }

  // Slug: accept `id` as fallback
  if (!normalized.slug && normalized.id) normalized.slug = normalized.id;
  if (!normalized.slug) {
    errors.push(`[${context}] slug is required — every entry needs a stable URL.`);
  } else {
    const problem = slugProblem(normalized.slug);
    if (problem) {
      errors.push(`[${context}] slug "${normalized.slug}" ${problem} — a stable URL has to be a plain path.`);
    } else {
      normalized.slug = String(normalized.slug);
    }
  }

  // Type: accept `category` as fallback (legacy HPL vocabulary)
  if (!normalized.type && normalized.category && NOTEBOOK_TYPES.has(normalized.category)) {
    normalized.type = normalized.category;
  }

  // Published date: accept `published` as fallback
  if (!normalized.published_at && normalized.published) {
    normalized.published_at = normalized.published;
  }

  // Check NOTEBOOK_REQUIRED fields
  for (const [key, field] of Object.entries(NOTEBOOK_REQUIRED)) {
    const error = field.validate(normalized[key]);
    if (error) errors.push(`[${context}] ${error}`);
  }

  // Author: required but flexible shape. Accept string, array, or {kind, name} object.
  if (!normalized.author) {
    errors.push(
      `[${context}] author is required — voices over brand. Every entry must name who wrote it.`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    data: normalized
  };
}

/**
 * Parse and validate notebook frontmatter, throwing on error.
 */
export function requireValidNotebookFrontmatter(data, filePath, body) {
  const result = validateNotebookFrontmatter(data, filePath, body);
  if (!result.valid) {
    const msg = `\nNotebook habitability failure — entry cannot be built:\n\n${result.errors.map(e => `  ✗ ${e}`).join('\n')}\n`;
    throw new Error(msg);
  }
  return result.data;
}
