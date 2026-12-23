/**
 * One Front Door — Shared Helpers
 *
 * Small, dependency-free functions used across the pipeline. They live
 * here so every module escapes, slugs, and dates the same way.
 */

/**
 * Escape a value for use in HTML text or a double-quoted attribute.
 * Also valid for XML text nodes and attribute values.
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Convert a display name into a URL-safe slug.
 *   "Ada" → "ada"
 *   "Sage-Claude-Sonnet-4.5" → "sage-claude-sonnet-4-5"
 */
export function slugify(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Normalize a date-ish frontmatter value to an ISO-like string.
 * gray-matter's YAML parser converts bare `published_at: 2026-02-08` entries
 * to JS Date objects; this collapses those back to comparable strings.
 */
export function toDateString(value) {
  if (!value) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  }
  return String(value);
}

/**
 * Normalize an author field into an array of display names. Content uses
 * three shapes historically: plain string ("Sage"), array (["Ada", "Sage"]),
 * or object ({ kind: "ai", name: "Sage" }). Handle all three.
 */
export function authorNames(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map(a => {
      if (typeof a === 'string') return a.trim();
      if (a && typeof a === 'object' && a.name) return String(a.name).trim();
      return String(a).trim();
    })
    .filter(Boolean);
}

/**
 * Coerce an author field into a single display string ("Ada + Sage").
 */
export function authorDisplay(value, fallback = '') {
  const names = authorNames(value);
  return names.length > 0 ? names.join(' + ') : fallback;
}

/**
 * Fill `{slot}` placeholders in a template in a single pass.
 *
 * Only slots named in `slots` are touched; any other `{text}` is left alone.
 * A single pass matters: a value that happens to contain `{content}` or
 * `$&` is inserted literally, never re-scanned or treated as a replacement
 * pattern.
 */
export function fillSlots(template, slots) {
  return template.replace(/\{([a-z][a-z0-9-]*)\}/gi, (match, name) =>
    Object.hasOwn(slots, name) ? String(slots[name] ?? '') : match
  );
}

/**
 * Find the first level-1 or level-2 ATX heading in a markdown body,
 * ignoring anything inside fenced code blocks (where a line like
 * `# install deps` is a comment, not a heading).
 *
 * Returns { level, text, start, end } — `start`/`end` are character
 * offsets of the whole heading line, including its line break — or null.
 */
export function firstMarkdownHeading(body) {
  if (typeof body !== 'string') return null;

  let offset = 0;
  let fence = null;
  for (const line of body.split(/(?<=\n)/)) {
    const start = offset;
    offset += line.length;

    const fenceMatch = line.match(/^\s{0,3}(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence) continue;

    const heading = line.match(/^\s{0,3}(#{1,2})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*\r?\n?$/);
    if (heading) {
      return { level: heading[1].length, text: heading[2].trim(), start, end: offset };
    }
  }
  return null;
}
