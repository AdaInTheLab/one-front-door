/**
 * One Front Door — public entry point
 *
 *   import { build, BuildError } from 'one-front-door';
 *
 * Most projects never import this: they run `ofd build` and `ofd dev`.
 * It exists for code that sits beside a built site — a test that builds a
 * project, or a small server that re-renders one room with live data.
 */

import { renderRoomDirectives } from './lib/rooms.js';

export { build, BuildError, loadProjectRooms } from './lib/build.js';
export { auditHTML, auditDist, formatAuditReport } from './lib/audit.js';
export { lookup } from './lib/data.js';

/**
 * Render the ::room[...] directives in a piece of text to HTML, filling
 * `each` and `from` rooms from `data` — the same rendering the build does.
 *
 * This is how something outside the build shows a visitor the same room the
 * build would have made, with fresher facts: load the project's rooms once
 * (loadProjectRooms), then render a directive with today's data.
 *
 * Values that come from `data` are HTML-escaped. The text itself is not
 * parsed as markdown — pass it directives, not prose.
 *
 * @param {string} source - text containing ::room[...] directives
 * @param {Map} rooms - from loadProjectRooms()
 * @param {object} [data] - what `each` and `from` read from
 * @returns {string} HTML
 */
export function renderRooms(source, rooms, data = {}) {
  return renderRoomDirectives(source, rooms, { data });
}
