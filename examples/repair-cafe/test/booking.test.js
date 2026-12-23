/**
 * The booking rules, with no server and no disk: what counts as a valid
 * request, who gets a slot when two people want it, and what a repeat or a
 * failed save does.
 */
import { describe, expect, test } from 'bun:test';
import seed from '../data/seed.json';
import {
  EXAMPLE_REF, book, bookingView, cleanInput, normaliseRef, problemView, randomRef, scenarioState,
  validate, viewData,
} from '../lib/cafe.js';

/** A store that lives in memory. */
function memoryStore(scenario = 'seed') {
  let state = scenarioState(seed, scenario);
  return {
    read: () => structuredClone(state),
    write(next) {
      if (next.failSaves) throw new Error('saving is off');
      state = structuredClone(next);
    },
  };
}

const lamp = (extra = {}) => ({
  token: 'token-0001',
  slot: '2027-01-16T11:00',
  itemType: 'lamp',
  details: 'Table lamp flickers, then goes off.',
  name: 'Sam Tester',
  email: 'sam@visitor.example',
  ...extra,
});

describe('booking a slot', () => {
  test('a good request books the slot and takes it off the list', () => {
    const store = memoryStore();
    const result = book(seed, store, lamp(), { makeRef: () => 'ARC-TEST01' });
    expect(result.status).toBe('booked');
    expect(result.booking).toMatchObject({ ref: 'ARC-TEST01', session: '2027-01-16', slot: '11:00' });

    const after = viewData(seed, store.read().bookings);
    expect(after.next.free).toBe(1);
    expect(after.next.placesText).toBe('1 of 6 bookable slots left');
    const slot = after.form.sessions[0].slots.find(s => s.value === '2027-01-16T11:00');
    expect(slot).toMatchObject({ state: 'booked', attrs: 'disabled' });
    // Free times carry no `required`: browsers report an unanswered required
    // radio as invalid before anyone has touched it.
    expect(after.form.sessions[0].slots.find(s => s.value === '2027-01-16T12:30').attrs).toBe('');
  });

  test('sending the same form twice books once', () => {
    const store = memoryStore();
    const first = book(seed, store, lamp());
    const second = book(seed, store, lamp());
    expect(second.status).toBe('duplicate');
    expect(second.booking.ref).toBe(first.booking.ref);
    expect(store.read().bookings.length).toBe(seed.bookings.length + 1);
  });

  test('the second person to ask for a slot is told it has gone, and what is left', () => {
    const store = memoryStore();
    book(seed, store, lamp());
    const result = book(seed, store, lamp({ token: 'token-0002', name: 'Kit Other' }));
    expect(result.status).toBe('taken');
    expect(result.errors.slot).toContain('11:00am slot on Saturday 16 January has just been taken');

    const summary = problemView(seed, store.read().bookings, 'taken', result.errors);
    expect(summary.title).toBe('That slot has just been taken');
    expect(summary.outro).toContain('Saturday 16 January (12:30pm)');
    expect(summary.outro).toContain('Saturday 6 February');
    // The message links to a time that can still be chosen.
    expect(summary.errors[0].href).toBe('#slot-2027-01-16-1230');
    expect(store.read().bookings.length).toBe(seed.bookings.length + 1);
  });

  test('a slot that was full from the start is refused the same way', () => {
    const result = book(seed, memoryStore('full'), lamp({ slot: '2027-01-16T12:30' }));
    expect(result.status).toBe('taken');
  });

  test('a save that fails books nothing and keeps what was typed', () => {
    const store = memoryStore('broken');
    const result = book(seed, store, lamp());
    expect(result.status).toBe('failed');
    expect(result.values.name).toBe('Sam Tester');
    expect(store.read().bookings.length).toBe(seed.bookings.length);
  });
});

describe('what counts as a valid request', () => {
  const check = (extra) => validate(seed, seed.bookings, cleanInput(lamp(extra)));

  test('a complete request has nothing wrong with it', () => {
    expect(check()).toEqual({});
  });

  test('each missing answer gets its own plain message', () => {
    const errors = validate(seed, seed.bookings, cleanInput({}));
    expect(errors).toEqual({
      slot: 'Choose a time',
      itemType: 'Tell us what kind of thing you’re bringing',
      details: 'Tell us what’s wrong with it, in a few words',
      name: 'Enter your name',
      email: 'Enter your email address',
    });
  });

  test('times and kinds of item we do not offer are refused', () => {
    expect(check({ slot: '2027-01-16T09:00' }).slot).toContain('isn’t a slot we offer');
    expect(check({ slot: '2031-01-01T10:00' }).slot).toContain('isn’t a slot we offer');
    expect(check({ slot: 'tomorrow' }).slot).toContain('isn’t a slot we offer');
    expect(check({ itemType: 'microwave' }).itemType).toBe('Choose one of the kinds of item listed');
  });

  test('email addresses and long answers are checked', () => {
    expect(check({ email: 'sam' }).email).toContain('like name@example.org');
    expect(check({ email: 'sam@visitor' }).email).toContain('like name@example.org');
    expect(check({ details: 'x'.repeat(401) }).details).toContain('400 characters or fewer');
    expect(check({ name: 'x'.repeat(81) }).name).toContain('80 characters or fewer');
  });

  test('input is trimmed, and anything that is not text is ignored', () => {
    expect(cleanInput({ name: '  Sam \n Tester ', email: ['a'], extra: 'dropped' }))
      .toEqual({ token: '', slot: '', itemType: '', details: '', name: 'Sam Tester', email: '' });
  });

  test('more than one mistake is an ordinary problem, even if the slot has also gone', () => {
    const store = memoryStore('full');
    const result = book(seed, store, lamp({ slot: '2027-01-16T12:30', email: 'nope' }));
    expect(result.status).toBe('invalid');
    expect(Object.keys(result.errors).sort()).toEqual(['email', 'slot']);
  });
});

describe('what the visitor is shown', () => {
  test('a booking says when, where, what to bring and what happens next', () => {
    const view = bookingView(seed, { ...lamp(), ref: 'ARC-TEST01', session: '2027-01-16', slot: '11:00' });
    expect(view).toMatchObject({
      ref: 'ARC-TEST01',
      dateLong: 'Saturday 16 January 2027',
      slotLabel: '11:00am',
      arriveBy: '10:50am',
      venueName: 'Alderbank Community Hall',
      venueStreet: '14 Weir Lane, Alderbank',
      venueWhere: 'The Garden Room, Alderbank Community Hall, 14 Weir Lane, Alderbank',
      doorsNote: ' The hall doors open at 9:45am.',
      guideHref: '/what-we-fix/lamps',
    });
    expect(view.bring).toContain('bulb');
  });

  test('the example reference can never be somebody’s booking', () => {
    // It is shown to everyone, so it must not open anything.
    expect(normaliseRef(EXAMPLE_REF)).toBe(EXAMPLE_REF);
    expect(seed.bookings.some(b => b.ref === EXAMPLE_REF)).toBe(false);
    for (let i = 0; i < 2000; i++) expect(randomRef()).not.toBe(EXAMPLE_REF);
    expect(randomRef()).not.toMatch(/[01ILOU]/);
  });

  test('booking references are forgiving about how they are typed', () => {
    expect(normaliseRef(' arc 4t9kmw ')).toBe('ARC-4T9KMW');
    expect(normaliseRef('4T9KMW')).toBe('ARC-4T9KMW');
    expect(normaliseRef('ARC-4T9')).toBe('');
    expect(normaliseRef('<b>hello world</b>')).toBe('');
  });

  test('a full session sends people to the next open date, and to the walk-in tables', () => {
    const full = viewData(seed, scenarioState(seed, 'full').bookings);
    expect(full.next).toMatchObject({
      status: 'full',
      placesText: 'All bookable slots are taken',
      actionHref: '/book#session-2027-02-06',
      actionLabel: 'Book a slot on Saturday 6 February instead',
      otherHref: '/sessions/without-booking',
    });
    expect(full.next.placesNote).toContain('The next date with bookable slots is Saturday 6 February.');
    expect(full.form.sessions[0].slotsNote).toContain('Every bookable slot on this date is taken');
  });

  test('dates in the structured data match the seed', () => {
    const data = viewData(seed, seed.bookings, { siteUrl: 'https://example.test' });
    expect(data.jsonld.nextEvent.startDate).toBe('2027-01-16T10:00:00+00:00');
    expect(data.jsonld.nextEvent.endDate).toBe('2027-01-16T13:00:00+00:00');
    expect(data.jsonld.nextEvent.location.address.streetAddress).toBe('14 Weir Lane');
    expect(data.jsonld.events.itemListElement.length).toBe(seed.sessions.length);
  });
});
