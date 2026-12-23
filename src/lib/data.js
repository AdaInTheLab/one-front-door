/**
 * One Front Door — Site Data
 *
 * Facts a site states in more than one place — the date of the next event,
 * a venue's address, an opening time — belong in one place: the `data`
 * object in ofd.config.js. Pages point at them:
 *
 *   The next session is on ::data[next.date].
 *
 * and rooms can be filled from them (see rooms.js: `from` and `each`).
 * A fact that is written once cannot disagree with itself between the page
 * a visitor reads and the metadata an agent reads.
 *
 * A token that points at nothing fails the build. A page that ships with a
 * blank where the date should be is worse than a page that doesn't ship.
 */

import { escapeHtml } from './util.js';

const TOKEN = /::data\[([^\]\s]+)\]/g;
const WHOLE_TOKEN = /^::data\[([^\]\s]+)\]$/;

/**
 * Follow a dotted path ("venue.address", "sessions.0.date") into an object.
 * Returns undefined when any step is missing.
 */
export function lookup(source, path) {
  if (source === null || source === undefined || typeof path !== 'string' || path === '') {
    return undefined;
  }
  let value = source;
  for (const key of path.split('.')) {
    if (value === null || value === undefined || typeof value !== 'object') return undefined;
    if (!Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

/**
 * Describe what *is* at the nearest existing parent of a missing path, so
 * the error can say what the author probably meant.
 */
function nearestKeys(data, path) {
  const parts = path.split('.');
  while (parts.length > 0) {
    parts.pop();
    const parent = parts.length === 0 ? data : lookup(data, parts.join('.'));
    if (parent && typeof parent === 'object') {
      const prefix = parts.length === 0 ? '' : `${parts.join('.')}.`;
      const keys = Object.keys(parent).slice(0, 12).map(k => `${prefix}${k}`);
      return keys.length > 0 ? keys : null;
    }
  }
  return null;
}

function missingMessage(data, path) {
  if (!data || typeof data !== 'object' || Object.keys(data).length === 0) {
    return `::data[${path}] points at site data, but ofd.config.js has no \`data\` to read from.`;
  }
  const near = nearestKeys(data, path);
  return `::data[${path}] points at nothing in the site data.` +
    (near ? ` Closest keys: ${near.join(', ')}.` : '');
}

function isPrintable(value) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/**
 * Replace every ::data[path] token in a piece of text.
 *
 * @param {string} text
 * @param {object} data - the site's data object
 * @param {object} [options]
 * @param {boolean} [options.escape] - HTML-escape the values (for text that
 *   is on its way to becoming HTML; site data is plain text, not markup)
 * @throws {Error} naming every token that points at nothing, or at a list
 *   or object where a single value was needed
 */
export function resolveDataTokens(text, data, options = {}) {
  if (typeof text !== 'string' || !text.includes('::data[')) return text;
  const problems = [];
  const out = text.replace(TOKEN, (token, path) => {
    const value = lookup(data, path);
    if (value === undefined || value === null) {
      problems.push(missingMessage(data, path));
      return token;
    }
    if (!isPrintable(value)) {
      problems.push(
        `::data[${path}] is ${Array.isArray(value) ? 'a list' : 'a group of values'}, not a single value — ` +
        `point at one of its entries, or fill a room from it with from="${path}" or each="${path}".`
      );
      return token;
    }
    return options.escape ? escapeHtml(String(value)) : String(value);
  });
  if (problems.length > 0) throw new Error([...new Set(problems)].join('\n'));
  return out;
}

/**
 * Resolve ::data tokens throughout a frontmatter value — strings, and
 * strings nested in lists and objects.
 *
 * A string that is *only* a token takes the data value as it is, whatever
 * its type, so structured metadata can be handed over whole:
 *
 *   jsonld:
 *     location: "::data[venue.place]"     # an object from the site data
 *
 * Values are not escaped here: frontmatter is plain text that the layout
 * escapes where it lands.
 */
export function resolveDataDeep(value, data) {
  if (typeof value === 'string') {
    const whole = value.match(WHOLE_TOKEN);
    if (whole) {
      const found = lookup(data, whole[1]);
      if (found === undefined || found === null) throw new Error(missingMessage(data, whole[1]));
      return found;
    }
    return resolveDataTokens(value, data);
  }
  if (Array.isArray(value)) return value.map(v => resolveDataDeep(v, data));
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const [key, v] of Object.entries(value)) out[key] = resolveDataDeep(v, data);
    return out;
  }
  return value;
}
