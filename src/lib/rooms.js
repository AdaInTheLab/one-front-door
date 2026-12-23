/**
 * One Front Door — Room Component System
 *
 * Rooms are components that declare their semantic contract.
 * A room that outputs a bare <div> is a room that fails the build.
 *
 * .ofd file format:
 *   <room element="article" requires="title, body">
 *     <h3>{title}</h3>
 *     {body}
 *   </room>
 */

import { readFileSync, readdirSync } from 'fs';
import { join, basename } from 'path';
import { escapeHtml } from './util.js';
import { lookup } from './data.js';

// Semantic elements that rooms are allowed to use as their root.
// No <div>, no <span>. Every room is a real thing.
//
// `fieldset` is here because a group of form controls is a real thing too:
// it names itself with a <legend>, the way a section names itself with a
// heading.
const ALLOWED_ELEMENTS = new Set([
  'article', 'section', 'aside', 'nav', 'header', 'footer',
  'li', 'figure', 'details', 'blockquote', 'main', 'dl', 'address',
  'fieldset'
]);

/**
 * Parse a .ofd room file into a room definition.
 */
export function parseRoom(content, filePath) {
  const roomMatch = content.match(
    /<room\s+element="([^"]+)"(?:\s+requires="([^"]*)")?\s*>([\s\S]*?)<\/room>/
  );

  if (!roomMatch) {
    throw new Error(
      `[${filePath}] Invalid room file — must contain a <room element="..." requires="..."> block.`
    );
  }

  const [, element, requiresStr, template] = roomMatch;

  if (!ALLOWED_ELEMENTS.has(element)) {
    throw new Error(
      `[${filePath}] Room element "${element}" is not semantic. ` +
      `Allowed: ${[...ALLOWED_ELEMENTS].join(', ')}. ` +
      `A room must be a real thing, not a container.`
    );
  }

  const requires = requiresStr
    ? requiresStr.split(',').map(s => s.trim()).filter(Boolean)
    : [];

  return {
    name: basename(filePath, '.ofd'),
    element,
    requires,
    template: template.trim(),
    filePath
  };
}

/**
 * Render a room with provided props.
 *
 * Two props are special, and apply to the room's wrapper element:
 *   class — added as the wrapper's class attribute
 *   label — added as the wrapper's aria-label (a `section` room needs one
 *           to pass the audit: a room needs a name)
 *
 * Prop values are inserted into the template as written — they may contain
 * HTML. Placeholders for props that weren't provided (and aren't required)
 * render as nothing.
 *
 * `template` lets the caller supply an already-prepared template (see
 * renderRoomDirectives, which expands a room's nested directives first).
 *
 * `wrapper` is where class and label are read from. It is the props unless
 * the caller says otherwise: a room filled from site data takes its class
 * and label from the directive only, so a data entry that happens to have
 * a `label` of its own (a time, a menu item) fills {label} in the template
 * without also becoming the wrapper's aria-label.
 */
export function renderRoom(room, props, template = room.template, wrapper = props) {
  // Validate all required props are present
  const missing = room.requires.filter(key => !Object.hasOwn(props, key));
  if (missing.length > 0) {
    throw new Error(
      `Room "${room.name}" requires: ${missing.join(', ')}. ` +
      `A room without its contents is an empty room.`
    );
  }

  // Replace {prop} placeholders in the template, in a single pass — a prop
  // value containing `{other}` or `$&` is inserted literally.
  const html = template.replace(/\{(\w+)\}/g, (_, key) =>
    Object.hasOwn(props, key) ? props[key] : ''
  );

  // Wrap in the semantic element
  const classAttr = wrapper.class ? ` class="${escapeHtml(wrapper.class)}"` : '';
  const labelAttr = wrapper.label ? ` aria-label="${escapeHtml(wrapper.label)}"` : '';
  return `<${room.element}${classAttr}${labelAttr}>\n${html}\n</${room.element}>`;
}

/**
 * Turn one entry of the site data into room props.
 *
 * Site data is plain text — a venue name, a date, something a visitor typed
 * into a form — so unlike props written in a directive, these values are
 * HTML-escaped. Only single values become props; nested lists and objects
 * are reached with a nested `each` or `from` inside the room's template.
 */
function propsFromData(item) {
  if (item === null || item === undefined) return {};
  if (typeof item !== 'object') return { value: clean(item) };
  const props = {};
  for (const [key, value] of Object.entries(item)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      props[key] = clean(value);
    }
  }
  return props;
}

// NUL never belongs in content, and it is what the nested-room placeholders
// below are made of — so it is stripped from data on the way in.
function clean(value) {
  return escapeHtml(String(value).replace(/\x00/g, ''));
}

/**
 * Process room directives in a piece of content.
 *
 * Syntax:
 *   ::room[member]{name="Sage" role="The Question Holder" description="..."}
 *
 * Two props fill a room from the site data (`data` in ofd.config.js)
 * instead of from the directive:
 *
 *   ::room[session]{each="sessions"}   one room per entry in a list
 *   ::room[venue]{from="venue"}        one room, from a single entry
 *
 * Each entry's values become the room's props. Props written in the
 * directive are kept and win over the entry's.
 *
 * A room's own template may contain directives. Inside a room filled from
 * data, `each` and `from` look in that entry first, then in the site data —
 * so a session room can lay out its own slots:
 *
 *   <room element="fieldset">
 *     <legend>{date}</legend>
 *     <ul>
 *     ::room[slot]{each="slots"}
 *     </ul>
 *   </room>
 *
 * Uses a manual parser to handle quoted values that may contain } and other
 * special chars. In the page pipeline this runs BEFORE markdown parsing, on
 * content whose code has already been protected.
 *
 * @param {string} content
 * @param {Map} rooms - loaded rooms
 * @param {object} [context]
 * @param {object} [context.data] - the site data
 * @param {object} [context.scope] - the data entry being rendered, if any
 * @param {number} [context.depth] - how deep in nested rooms we are
 * @throws {Error} for an unknown room, a missing required prop, or an
 *   `each`/`from` that points at nothing
 */
export function renderRoomDirectives(content, rooms, context = {}) {
  const { data, scope, depth = 0 } = context;
  if (depth > 12) {
    throw new Error('Rooms are nested more than 12 deep — a room is probably including itself.');
  }

  const find = (path) => {
    const local = lookup(scope, path);
    return local !== undefined ? local : lookup(data, path);
  };

  // Render one room for one data entry (or for none).
  const renderOne = (room, props, entry, wrapper = props) => {
    let template = room.template;
    const held = [];
    if (template.includes('::room[')) {
      // Expand the template's own directives first and park their output,
      // so that filling this room's {placeholders} can't reach into it.
      template = renderRoomDirectives(template, rooms, {
        data,
        scope: entry,
        depth: depth + 1,
        hold: (html) => {
          held.push(html);
          return `\x00OFDROOM_${held.length - 1}\x00`;
        },
      });
    }
    const html = renderRoom(room, props, template, wrapper);
    return held.length === 0
      ? html
      : html.replace(/\x00OFDROOM_(\d+)\x00/g, (_, i) => held[Number(i)]);
  };

  const marker = '::room[';
  let result = '';
  let cursor = 0;

  while (cursor < content.length) {
    const start = content.indexOf(marker, cursor);
    if (start === -1) {
      result += content.slice(cursor);
      break;
    }

    // Add everything before the directive
    result += content.slice(cursor, start);

    // Parse room name: ::room[name]
    const nameStart = start + marker.length;
    const nameEnd = content.indexOf(']', nameStart);
    if (nameEnd === -1) {
      result += marker;
      cursor = nameStart;
      continue;
    }
    const roomName = content.slice(nameStart, nameEnd);

    // Expect { after ]
    if (content[nameEnd + 1] !== '{') {
      result += content.slice(start, nameEnd + 1);
      cursor = nameEnd + 1;
      continue;
    }

    // Parse props block with balanced braces, respecting quotes
    const propsStart = nameEnd + 2;
    let i = propsStart;
    let inQuote = false;
    while (i < content.length) {
      if (content[i] === '"' && content[i - 1] !== '\\') {
        inQuote = !inQuote;
      } else if (content[i] === '}' && !inQuote) {
        break;
      }
      i++;
    }

    if (i >= content.length) {
      // Unclosed directive, pass through
      result += content.slice(start, propsStart);
      cursor = propsStart;
      continue;
    }

    const propsStr = content.slice(propsStart, i);
    cursor = i + 1; // skip the closing }

    // Resolve the room
    const room = rooms.get(roomName);
    if (!room) {
      const available = rooms.size > 0 ? [...rooms.keys()].join(', ') : '(none)';
      throw new Error(`Room "${roomName}" not found. Available rooms: ${available}`);
    }

    // Parse props from key="value" pairs
    const props = {};
    const propRegex = /(\w+)="((?:[^"\\]|\\.)*)"/g;
    let propMatch;
    while ((propMatch = propRegex.exec(propsStr)) !== null) {
      props[propMatch[1]] = propMatch[2].replace(/\\"/g, '"');
    }

    let html;
    if (Object.hasOwn(props, 'each') && Object.hasOwn(props, 'from')) {
      throw new Error(
        `Room "${roomName}" has both each="${props.each}" and from="${props.from}" — ` +
        'use each for a list, or from for a single entry, not both.'
      );
    }
    if (Object.hasOwn(props, 'each')) {
      const { each, ...own } = props;
      const list = find(each);
      if (!Array.isArray(list)) {
        throw new Error(
          `Room "${roomName}" has each="${each}", but ` +
          (list === undefined
            ? 'the site data has nothing there'
            : 'what the site data has there is not a list') +
          ' — check `data` in ofd.config.js.'
        );
      }
      html = list
        .map(entry => renderOne(room, { ...propsFromData(entry), ...own }, entry, own))
        .join('\n');
    } else if (Object.hasOwn(props, 'from')) {
      const { from, ...own } = props;
      const entry = find(from);
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error(
          `Room "${roomName}" has from="${from}", but ` +
          (entry === undefined || entry === null
            ? 'the site data has nothing there'
            : 'what the site data has there is not a group of named values') +
          ' — check `data` in ofd.config.js.'
        );
      }
      html = renderOne(room, { ...propsFromData(entry), ...own }, entry, own);
    } else {
      html = renderOne(room, props, scope);
    }

    result += context.hold ? context.hold(html) : html;
  }

  return result;
}

/**
 * Load all rooms from a directory.
 * Returns a Map of room name -> room definition.
 *
 * Pass an existing Map as `into` to layer one directory over another —
 * rooms loaded later replace earlier rooms of the same name.
 */
export function loadRooms(roomsDir, into = new Map()) {
  const rooms = into;

  let files;
  try {
    files = readdirSync(roomsDir).filter(f => f.endsWith('.ofd'));
  } catch {
    return rooms; // No rooms directory is fine — pages can be pure markdown
  }

  for (const file of files) {
    const filePath = join(roomsDir, file);
    const content = readFileSync(filePath, 'utf-8');
    const room = parseRoom(content, filePath);
    rooms.set(room.name, room);
  }

  return rooms;
}
