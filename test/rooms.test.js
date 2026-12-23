import { describe, expect, test } from 'bun:test';
import { parseRoom, renderRoom } from '../src/lib/rooms.js';

const member = parseRoom(
  `<room element="li" requires="name, role">\n  <strong>{name}</strong> — <em>{role}</em>. {note}\n</room>`,
  '/rooms/member.ofd'
);

describe('parseRoom', () => {
  test('reads the name, element, required props and template', () => {
    expect(member).toMatchObject({ name: 'member', element: 'li', requires: ['name', 'role'] });
    expect(member.template).toContain('<strong>{name}</strong>');
  });

  test('refuses a non-semantic root element', () => {
    expect(() => parseRoom('<room element="div">x</room>', 'bad.ofd')).toThrow(/not semantic/);
    expect(() => parseRoom('<room element="span">x</room>', 'bad.ofd')).toThrow(/not semantic/);
  });

  test('refuses a file with no <room> block', () => {
    expect(() => parseRoom('<section>nope</section>', 'bad.ofd')).toThrow(/Invalid room file/);
  });
});

describe('renderRoom', () => {
  test('fills props and wraps the template in the declared element', () => {
    expect(renderRoom(member, { name: 'Sage', role: 'Researcher', note: 'Fox.' }))
      .toBe('<li>\n<strong>Sage</strong> — <em>Researcher</em>. Fox.\n</li>');
  });

  test('fails when a required prop is missing', () => {
    expect(() => renderRoom(member, { name: 'Sage' })).toThrow(/requires: role/);
  });

  test('renders an optional prop that was not provided as nothing', () => {
    expect(renderRoom(member, { name: 'Sage', role: 'Researcher' })).not.toContain('{note}');
  });

  test('inserts values literally — no replacement patterns, no re-substitution', () => {
    const html = renderRoom(member, { name: '$& {role}', role: 'R' });
    expect(html).toContain('<strong>$& {role}</strong>');
  });

  test('puts class and label on the wrapper, escaped', () => {
    const room = parseRoom('<room element="section" requires="body">{body}</room>', 'panel.ofd');
    expect(renderRoom(room, { body: 'x', class: 'a "b"', label: 'Tom & Jerry' }))
      .toBe('<section class="a &quot;b&quot;" aria-label="Tom &amp; Jerry">\nx\n</section>');
  });
});

describe('rooms filled from site data', () => {
  const { renderRoomDirectives } = require('../src/lib/rooms.js');
  const rooms = new Map([
    ['member', member],
    ['slot', parseRoom('<room element="li" requires="time">\n<input type="radio" id="{id}" {attrs}><label for="{id}">{time}</label>\n</room>', 'slot.ofd')],
    ['session', parseRoom('<room element="fieldset" requires="date">\n<legend>{date}</legend>\n<ul>\n::room[slot]{each="slots"}\n</ul>\n</room>', 'session.ofd')],
    ['venue', parseRoom('<room element="address">\n{name}, {street}\n</room>', 'venue.ofd')],
  ]);
  const data = {
    venue: { name: 'Hall & Garden', street: '14 Weir Lane' },
    people: [{ name: 'Ines', role: 'Sewing' }, { name: '<b>Tomasz</b>', role: 'Electrics' }],
    sessions: [
      { date: '16 January', slots: [{ id: 's1', time: '10:00', attrs: 'disabled' }, { id: 's2', time: '10:30', attrs: '' }] },
      { date: '6 February', slots: [] },
    ],
  };
  const render = (source, extra = {}) => renderRoomDirectives(source, rooms, { data, ...extra });

  test('a data entry\'s own label fills {label} without naming the wrapper', () => {
    const withLabel = new Map([
      ['choice', parseRoom('<room element="li" requires="label">\n<label for="{id}">{label}</label>\n</room>', 'choice.ofd')],
    ]);
    const choices = { times: [{ id: 't1', label: '10:30am', class: 'from-data' }] };
    const html = renderRoomDirectives('::room[choice]{each="times"}', withLabel, { data: choices });
    expect(html).toContain('<label for="t1">10:30am</label>');
    expect(html).not.toContain('aria-label');
    expect(html).not.toContain('class="from-data"');

    // The directive still names and classes the wrapper.
    const named = renderRoomDirectives('::room[choice]{each="times" class="slot" label="A time"}', withLabel, { data: choices });
    expect(named).toContain('<li class="slot" aria-label="A time">');
  });

  test('a fieldset can be a room', () => {
    expect(rooms.get('session').element).toBe('fieldset');
  });

  test('each renders one room per entry, and escapes the data', () => {
    const html = render('::room[member]{each="people"}');
    expect(html).toContain('<strong>Ines</strong> — <em>Sewing</em>');
    expect(html).toContain('<strong>&lt;b&gt;Tomasz&lt;/b&gt;</strong>');
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html).not.toMatch(/\n\s*\n/); // no blank lines: markdown keeps it as one HTML block
  });

  test('from renders one room from one entry', () => {
    expect(render('::room[venue]{from="venue"}')).toBe('<address>\nHall &amp; Garden, 14 Weir Lane\n</address>');
  });

  test('props written in the directive are kept, and win', () => {
    const html = render('::room[member]{each="people" role="Volunteer" class="fixer"}');
    expect(html).toContain('<li class="fixer">');
    expect(html).toContain('<em>Volunteer</em>');
    expect(html).not.toContain('Sewing');
  });

  test('a room can lay out a list of its own entry', () => {
    const html = render('::room[session]{each="sessions"}');
    expect(html.match(/<fieldset>/g)).toHaveLength(2);
    expect(html).toContain('<legend>16 January</legend>');
    expect(html).toContain('<input type="radio" id="s1" disabled><label for="s1">10:00</label>');
    expect(html).toContain('<input type="radio" id="s2" ><label for="s2">10:30</label>');
    // The second session has no slots: its list is empty, not borrowed.
    expect(html.slice(html.indexOf('6 February'))).not.toContain('<li>');
  });

  test('nested output is not re-read as placeholders or directives', () => {
    const tricky = { sessions: [{ date: 'D', slots: [{ id: 'x', time: '{date} ::room[venue]{from="venue"}', attrs: '' }] }] };
    const html = renderRoomDirectives('::room[session]{each="sessions"}', rooms, { data: tricky });
    expect(html).toContain('<label for="x">{date} ::room[venue]{from=&quot;venue&quot;}</label>');
  });

  test('a missing or mistyped path is an error that names the room and the path', () => {
    expect(() => render('::room[member]{each="volunteers"}')).toThrow(/Room "member" has each="volunteers".*nothing there/);
    expect(() => render('::room[member]{each="venue"}')).toThrow(/not a list/);
    expect(() => render('::room[venue]{from="people"}')).toThrow(/not a group of named values/);
    expect(() => render('::room[venue]{from="nowhere"}')).toThrow(/Room "venue" has from="nowhere"/);
    expect(() => render('::room[venue]{from="venue" each="people"}')).toThrow(/not both/);
  });

  test('an entry missing a required value is still an empty room', () => {
    expect(() => renderRoomDirectives('::room[member]{each="people"}', rooms, { data: { people: [{ name: 'Ines' }] } }))
      .toThrow(/requires: role/);
  });

  test('a room that includes itself is caught', () => {
    const loop = new Map([['loop', parseRoom('<room element="section">\n::room[loop]{}\n</room>', 'loop.ofd')]]);
    expect(() => renderRoomDirectives('::room[loop]{}', loop)).toThrow(/nested more than 12 deep/);
  });
});
