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
