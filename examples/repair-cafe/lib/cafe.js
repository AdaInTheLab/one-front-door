/**
 * Alderbank Repair Café — what the café knows, in one place.
 *
 * The site (ofd.config.js) and the booking desk (server.js) both get their
 * facts here, from data/seed.json plus whatever has been booked since. The
 * site is built from the seed; the desk shows the same rooms with the
 * bookings as they stand now. Neither of them works out a date, a slot or
 * an address for itself.
 *
 * Nothing in this file touches the disk or the network.
 */

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

export const ITEM_TYPES = [
  {
    value: 'lamp',
    label: 'Lamp or light',
    bring: 'Bring the lamp with its plug still on, the bulb it normally uses, any loose parts, and its shade if that comes off easily.',
    guideHref: '/what-we-fix/lamps',
    guideLabel: 'What to bring for a lamp',
  },
  {
    value: 'small-electrical',
    label: 'Small electrical — kettle, toaster, radio, hairdryer',
    bring: 'Bring its lead and plug, and empty out any water or crumbs first.',
    guideHref: '/what-we-fix/small-electricals',
    guideLabel: 'What to bring for a small electrical',
  },
  {
    value: 'clothing',
    label: 'Clothing or textiles',
    bring: 'Bring it clean and dry, with any buttons, zips or patches you want used.',
    guideHref: '/what-we-fix/clothes-and-textiles',
    guideLabel: 'What to bring for clothes and textiles',
  },
  {
    value: 'other',
    label: 'Something else',
    bring: 'Bring every part of it you still have, loose pieces included.',
    guideHref: '/what-we-fix',
    guideLabel: 'Check what we can and can’t take',
  },
];

export const LIMITS = { name: 80, email: 120, details: 400 };

// ─── Dates and times ────────────────────────────────────────────────────

function parseDate(id) {
  const [y, m, d] = id.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** "Saturday 16 January 2027" */
export function dateLong(id) {
  const d = parseDate(id);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "Saturday 16 January" */
export function dateNoYear(id) {
  const d = parseDate(id);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "10:30am", "12 noon", "1pm" (whole hours drop the minutes when `short`). */
export function clock(time, short = false) {
  const [h, m] = time.split(':').map(Number);
  if (h === 12 && m === 0) return '12 noon';
  const hour = h % 12 === 0 ? 12 : h % 12;
  const suffix = h < 12 ? 'am' : 'pm';
  return short && m === 0 ? `${hour}${suffix}` : `${hour}:${String(m).padStart(2, '0')}${suffix}`;
}

/** Ten minutes before a slot: when to arrive. */
function arriveBy(time) {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m - 10;
  return clock(`${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`);
}

/**
 * Where a session is, written one way everywhere: room, hall, street, town.
 * "The Garden Room, Alderbank Community Hall, 14 Weir Lane, Alderbank".
 */
export function whereLine(seed) {
  const { room, name, street, town } = seed.venue;
  const roomFirst = room ? `${room.charAt(0).toUpperCase()}${room.slice(1)}, ` : '';
  return `${roomFirst}${name}, ${street}, ${town}`;
}

// ─── Sessions and slots ─────────────────────────────────────────────────

export function slotValue(sessionId, time) {
  return `${sessionId}T${time}`;
}

/** Split "2027-01-16T11:00" into its session and time — or null. */
export function parseSlot(value) {
  const m = typeof value === 'string' && value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/);
  return m ? { session: m[1], slot: m[2] } : null;
}

export function isTaken(bookings, sessionId, time) {
  return bookings.some(b => b.session === sessionId && b.slot === time);
}

function sessionView(seed, bookings, session, chosen) {
  const slots = session.slots.map(time => {
    const value = slotValue(session.id, time);
    const taken = isTaken(bookings, session.id, time);
    return {
      value,
      inputId: `slot-${session.id}-${time.replace(':', '')}`,
      label: clock(time),
      state: taken ? 'booked' : '',
      // Attribute words for the radio button, straight into the tag.
      attrs: taken ? 'disabled' : (value === chosen ? 'checked' : ''),
    };
  });
  const free = slots.filter(s => s.state === '').length;
  const total = slots.length;
  const full = free === 0;
  const long = dateLong(session.id);

  return {
    id: session.id,
    dateLong: long,
    dateNoYear: dateNoYear(session.id),
    time: `${clock(session.start, true)} to ${clock(session.end, true)}`,
    doorsOpen: session.doors ? clock(session.doors) : clock(session.start, true),
    venueName: seed.venue.name,
    venueStreet: `${seed.venue.street}, ${seed.venue.town}`,
    venueWhere: whereLine(seed),
    free,
    total,
    status: full ? 'full' : 'open',
    placesText: full
      ? 'All bookable slots are taken'
      : `${free} of ${total} bookable slots left`,
    placesNote: full ? '' : 'Booking is free. You can also come without one.',
    actionHref: `/book#session-${session.id}`,
    actionLabel: `Book a slot on ${dateNoYear(session.id)}`,
    otherHref: '/sessions/without-booking',
    otherLabel: 'Come without a booking',
    slotsNote: full
      ? 'Every bookable slot on this date is taken. Choose another date, or come without a booking: walk-in repairs are first come, first served.'
      : '',
    slots,
  };
}

/**
 * Every session, each knowing where to send someone it can't fit in:
 * a full session points at the next date that still has a slot, and at
 * the walk-in tables.
 */
function sessionsView(seed, bookings, chosen) {
  const views = seed.sessions.map(s => sessionView(seed, bookings, s, chosen));
  views.forEach((view, i) => {
    if (view.status !== 'full') return;
    const open = views.find((v, j) => j > i && v.free > 0) || views.find(v => v.free > 0);
    const walkIn = 'You can still come on this date without a booking: the walk-in tables are first come, first served.';
    if (open) {
      view.placesNote = `${walkIn} The next date with bookable slots is ${open.dateNoYear}.`;
      view.actionHref = `/book#session-${open.id}`;
      view.actionLabel = `Book a slot on ${open.dateNoYear} instead`;
      view.otherLabel = `Come without a booking on ${view.dateNoYear}`;
    } else {
      view.placesNote = walkIn;
      view.actionHref = '/sessions/without-booking';
      view.actionLabel = `Come without a booking on ${view.dateNoYear}`;
      view.otherHref = '/sessions#full';
      view.otherLabel = 'What to do when a session is full';
    }
  });
  return views;
}

function eventJsonLd(seed, siteUrl, session) {
  return {
    '@type': 'Event',
    name: `${seed.cafe.name} — ${dateLong(session.id)}`,
    description: 'A free, volunteer-run repair session. Bring a broken lamp, small appliance or piece of clothing and mend it with a volunteer.',
    startDate: `${session.id}T${session.start}:00${session.utcOffset}`,
    endDate: `${session.id}T${session.end}:00${session.utcOffset}`,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    isAccessibleForFree: true,
    url: `${siteUrl}/sessions#session-${session.id}`,
    location: placeJsonLd(seed),
    organizer: { '@type': 'Organization', name: seed.cafe.name, url: siteUrl },
  };
}

function placeJsonLd(seed) {
  return {
    '@type': 'Place',
    name: seed.venue.name,
    address: {
      '@type': 'PostalAddress',
      streetAddress: seed.venue.street,
      addressLocality: seed.venue.town,
    },
  };
}

/**
 * The next session as the walk-in page shows it. Someone reading that page
 * is already where "come without a booking" leads, so its second link goes
 * to the directions instead, and a full date never links back to itself.
 */
function walkInView(sessions) {
  const next = sessions[0];
  const view = { ...next, otherHref: '/visit', otherLabel: 'How to find us' };
  if (next.status === 'full') {
    view.placesNote = view.placesNote.replace('You can still come on this date without a booking', 'You can still come on this date');
    if (next.actionHref === '/sessions/without-booking') {
      view.actionHref = '/visit';
      view.actionLabel = 'How to find us';
      view.otherHref = '/sessions';
      view.otherLabel = 'All dates';
    }
  }
  return view;
}

/**
 * The next session as a "what we fix" page shows it: the same card, with
 * its booking link carrying the kind of item, so the form arrives with
 * that item already chosen.
 */
function bringView(sessions, itemType) {
  const next = sessions[0];
  return { ...next, actionHref: next.actionHref.replace(/^\/book#/, `/book?item=${itemType}#`) };
}

// ─── The booking form ───────────────────────────────────────────────────

const FIELDS = ['slot', 'itemType', 'details', 'name', 'email'];

/** Trim and bound what a visitor sent. Unknown fields are dropped. */
export function cleanInput(input = {}) {
  const text = (v, max) => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, max + 1);
  return {
    token: text(input.token, 64),
    slot: text(input.slot, 32),
    itemType: text(input.itemType, 32),
    details: text(input.details, LIMITS.details),
    name: text(input.name, LIMITS.name),
    email: text(input.email, LIMITS.email),
  };
}

/**
 * Check a cleaned booking request against the sessions and the bookings so
 * far. Returns { field: message } — empty when the request can be booked.
 */
export function validate(seed, bookings, values) {
  const errors = {};
  const chosen = parseSlot(values.slot);
  const session = chosen && seed.sessions.find(s => s.id === chosen.session);

  if (!values.slot) {
    errors.slot = 'Choose a time';
  } else if (!session || !session.slots.includes(chosen.slot)) {
    errors.slot = 'Choose one of the times listed — that one isn’t a slot we offer';
  } else if (isTaken(bookings, chosen.session, chosen.slot)) {
    // Say whether there is still a time that day, because "another time"
    // and "another date" are different errands.
    const sameDay = session.slots.some(time => !isTaken(bookings, session.id, time));
    errors.slot = sameDay
      ? `The ${clock(chosen.slot)} slot on ${dateNoYear(chosen.session)} has just been taken — choose another time`
      : `The ${clock(chosen.slot)} slot on ${dateNoYear(chosen.session)} has just been taken, and that date has no bookable slots left — choose another date`;
  }

  if (!values.itemType) {
    errors.itemType = 'Tell us what kind of thing you’re bringing';
  } else if (!ITEM_TYPES.some(t => t.value === values.itemType)) {
    errors.itemType = 'Choose one of the kinds of item listed';
  }

  if (!values.details) {
    errors.details = 'Tell us what’s wrong with it, in a few words';
  } else if (values.details.length > LIMITS.details) {
    errors.details = `Keep the description to ${LIMITS.details} characters or fewer`;
  }

  if (!values.name) {
    errors.name = 'Enter your name';
  } else if (values.name.length > LIMITS.name) {
    errors.name = `Keep your name to ${LIMITS.name} characters or fewer`;
  }

  if (!values.email) {
    errors.email = 'Enter your email address';
  } else if (values.email.length > LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    errors.email = 'Enter an email address in the usual form, like name@example.org';
  }

  return errors;
}

/** True when the only thing wrong is that the chosen slot has gone. */
export function isSlotClash(seed, bookings, values, errors) {
  const chosen = parseSlot(values.slot);
  return Boolean(
    errors.slot && chosen &&
    seed.sessions.some(s => s.id === chosen.session && s.slots.includes(chosen.slot)) &&
    isTaken(bookings, chosen.session, chosen.slot)
  );
}

function formView(seed, bookings, form = {}) {
  const values = { token: '', slot: '', itemType: '', details: '', name: '', email: '', ...(form.values || {}) };
  const errors = form.errors || {};
  const view = {
    token: values.token,
    details: values.details,
    name: values.name,
    email: values.email,
    // The built site has no booking desk behind it, so its form says so and
    // can't be sent. The desk (server.js) shows the same form switched on.
    deskNote: form.open
      ? ''
      : `Bookings are switched off on this copy of the site. To book, email ${seed.cafe.email} or phone ${seed.cafe.phone}. You can also come without a booking.`,
    // Arriving from "Book a slot for your lamp" ticks the lamp. Say so in
    // words: a ticked circle is easy to miss, and invisible in plain text.
    itemNote: form.preselected && ITEM_TYPES.some(t => t.value === values.itemType)
      ? `“${ITEM_TYPES.find(t => t.value === values.itemType).label}” is already chosen for you. Change it if that isn’t right.`
      : '',
    submitAttrs: form.open ? '' : 'disabled',
    sessions: sessionsView(seed, bookings, values.slot),
    itemTypes: ITEM_TYPES.map(t => ({
      value: t.value,
      inputId: `item-${t.value}`,
      label: t.label,
      attrs: t.value === values.itemType ? 'checked' : '',
    })),
  };
  for (const field of FIELDS) {
    view[`${field}Error`] = errors[field] ? `Problem: ${errors[field]}` : '';
    view[`${field}Invalid`] = errors[field] ? 'true' : 'false';
  }
  return view;
}

/**
 * The error summary shown above the form. `kind` says what went wrong:
 * 'invalid' (fix the fields), 'taken' (the slot went), 'failed' (we
 * couldn't save it).
 */
export function problemView(seed, bookings, kind, errors = {}, lostSlot = '') {
  const sessions = sessionsView(seed, bookings);
  // The slot that went, if one did: look for another time that day first.
  const lost = parseSlot(lostSlot);
  const lostSession = lost && sessions.find(s => s.id === lost.session);
  const sameDayFree = lostSession ? lostSession.slots.find(slot => slot.state === '') : null;
  const firstFree = sameDayFree || sessions.flatMap(s => s.slots).find(slot => slot.state === '');
  const walkIn = '/sessions/without-booking';
  // Each message links to the control it is about, so following the link
  // puts a keyboard or screen reader user on the thing to change.
  const anchors = {
    slot: firstFree ? `#${firstFree.inputId}` : '#choose-a-time',
    itemType: `#item-${ITEM_TYPES[0].value}`,
    details: '#details',
    name: '#name',
    email: '#email',
  };
  const items = FIELDS.filter(f => errors[f]).map(f => ({ href: anchors[f], message: errors[f] }));
  // Which date the first free time is on, to name it in a link.
  const firstFreeSession = firstFree && sessions.find(s => s.slots.includes(firstFree));
  const stillFree = sessions
    .filter(s => s.free > 0)
    .map(s => `${s.dateNoYear} (${s.slots.filter(x => x.state === '').map(x => x.label).join(', ')})`);

  if (kind === 'taken') {
    const dayFull = lostSession && !sameDayFree;
    return {
      title: 'That slot has just been taken',
      intro: (dayFull
        ? `Someone else booked it while you were filling in the form, and ${lostSession.dateNoYear} now has no bookable slots left. `
        : 'Someone else booked it while you were filling in the form. ') +
        'Nothing has been booked for you yet. Everything else you entered is still here.',
      outro: stillFree.length > 0
        ? `Still free: ${stillFree.join('; ')}.`
        : 'Every bookable slot is now taken.',
      // Both ways forward are links: pick another slot, or walk in.
      // The links lead with what to do, and name the date they go to.
      errors: [
        ...(firstFree ? [{
          href: `#${firstFree.inputId}`,
          message: sameDayFree
            ? `Choose another time on ${firstFreeSession.dateNoYear}`
            : `Choose a time on ${firstFreeSession.dateNoYear} instead`,
        }] : []),
        {
          href: walkIn,
          message: `Or come without a booking${lostSession ? ` on ${lostSession.dateNoYear}` : ''}: walk-in repairs are first come, first served`,
        },
      ],
    };
  }
  if (kind === 'unreadable') {
    return {
      title: 'We couldn’t read that booking',
      intro: 'The form didn’t arrive in the shape we expected, so nothing has been booked.',
      outro: 'Fill in the form below and try again.',
      errors: [],
    };
  }
  if (kind === 'failed') {
    return {
      title: 'We couldn’t save your booking',
      intro: 'Something went wrong on our side, and nothing has been booked. What you entered is still in the form below.',
      outro: `If it keeps happening, phone ${seed.cafe.phone}.`,
      errors: [
        { href: '#submit', message: 'Try once more with the “Book this slot” button' },
        { href: walkIn, message: 'Or come without a booking: walk-in repairs are first come, first served' },
      ],
    };
  }
  return {
    title: 'There is a problem with your booking',
    intro: 'Nothing has been booked yet. Check these and try again:',
    outro: '',
    errors: items,
  };
}

// ─── A booking, as its owner sees it ────────────────────────────────────

export function bookingView(seed, booking) {
  const item = ITEM_TYPES.find(t => t.value === booking.itemType) || ITEM_TYPES[ITEM_TYPES.length - 1];
  const session = seed.sessions.find(s => s.id === booking.session);
  return {
    ref: booking.ref,
    name: booking.name,
    dateLong: dateLong(booking.session),
    slotLabel: clock(booking.slot),
    arriveBy: arriveBy(booking.slot),
    doorsNote: session && session.doors ? ` The hall doors open at ${clock(session.doors)}.` : '',
    sessionTime: session ? `${clock(session.start, true)} to ${clock(session.end, true)}` : '',
    venueName: seed.venue.name,
    venueRoom: seed.venue.room,
    venueStreet: `${seed.venue.street}, ${seed.venue.town}`,
    venueWhere: whereLine(seed),
    itemLabel: item.label,
    details: booking.details,
    bring: item.bring,
    guideHref: item.guideHref,
    guideLabel: item.guideLabel,
    email: seed.cafe.email,
    phone: seed.cafe.phone,
  };
}

/** What to say when a booking reference matches nothing. */
export function missingBookingView(seed, ref) {
  return {
    title: ref ? `We can’t find a booking with the reference ${ref}` : 'Enter your booking reference',
    intro: `Check the reference and try again. It starts with ARC- and has six more letters or numbers, like ${EXAMPLE_REF}.`,
    outro: `If you have lost it, email ${seed.cafe.email} with your name and the date you booked.`,
  };
}

/** "arc 4t9kmw" → "ARC-4T9KMW". Returns '' for anything that can't be one. */
export function normaliseRef(input) {
  const raw = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('ARC') ? raw.slice(3) : raw;
  return /^[A-Z0-9]{6}$/.test(body) ? `ARC-${body}` : '';
}

const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // no 0/O, 1/I/L, U

/**
 * The reference shown as an example. It has a 1 in it, which no real
 * reference ever has, so the example can never open somebody's booking.
 */
export const EXAMPLE_REF = 'ARC-AB12CD';

export function randomRef() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return 'ARC-' + [...bytes].map(b => REF_ALPHABET[b % REF_ALPHABET.length]).join('');
}

// ─── Making a booking ───────────────────────────────────────────────────

/**
 * Try to book. Reads the bookings, decides, and (only if everything is in
 * order) writes one more — with nothing awaited in between, so two requests
 * for the same slot can't both win.
 *
 * Returns one of:
 *   { status: 'booked', booking }
 *   { status: 'duplicate', booking }   the same form was sent twice
 *   { status: 'invalid', values, errors }
 *   { status: 'taken', values, errors } someone else got the slot first
 *   { status: 'failed', values }       the booking couldn't be saved
 */
export function book(seed, store, input, options = {}) {
  const makeRef = options.makeRef || randomRef;
  const values = cleanInput(input);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(values.token)) values.token = '';

  const state = store.read();
  const bookings = state.bookings;

  if (values.token) {
    const already = bookings.find(b => b.token === values.token);
    if (already) return { status: 'duplicate', booking: already };
  }

  const errors = validate(seed, bookings, values);
  if (Object.keys(errors).length > 0) {
    const onlySlot = Object.keys(errors).length === 1 && isSlotClash(seed, bookings, values, errors);
    return { status: onlySlot ? 'taken' : 'invalid', values, errors };
  }

  const chosen = parseSlot(values.slot);
  let ref = makeRef();
  while (bookings.some(b => b.ref === ref)) ref = makeRef();

  const booking = {
    ref,
    session: chosen.session,
    slot: chosen.slot,
    itemType: values.itemType,
    details: values.details,
    name: values.name,
    email: values.email,
    token: values.token,
  };

  try {
    store.write({ ...state, bookings: [...bookings, booking] });
  } catch {
    return { status: 'failed', values };
  }
  return { status: 'booked', booking };
}

// ─── Starting points for the booking desk ───────────────────────────────

const STAND_INS = ['Aroha Tane', 'Bea Lindqvist', 'Chidi Eze', 'Dara Quinn', 'Emre Kaya', 'Fen Zhou'];

/**
 * The bookings a reset puts back.
 *   seed   — data/seed.json as written
 *   full   — the first session has every bookable slot taken
 *   broken — as seed, but the desk fails to save (to rehearse a bad day)
 */
export const SCENARIOS = ['seed', 'full', 'broken'];

export function scenarioState(seed, scenario = 'seed') {
  if (!SCENARIOS.includes(scenario)) {
    throw new Error(`Unknown scenario "${scenario}". Choose one of: ${SCENARIOS.join(', ')}.`);
  }
  const bookings = seed.bookings.map(b => ({ ...b }));
  if (scenario === 'full') {
    const first = seed.sessions[0];
    first.slots.filter(time => !isTaken(bookings, first.id, time)).forEach((time, i) => {
      bookings.push({
        ref: `ARC-FULL${String(i + 1).padStart(2, '0')}`,
        session: first.id,
        slot: time,
        itemType: 'small-electrical',
        details: 'Stand-in booking used to fill the session.',
        name: STAND_INS[i % STAND_INS.length],
        email: `stand-in-${i + 1}@visitor.example`,
      });
    });
  }
  return { scenario, failSaves: scenario === 'broken', bookings };
}

// ─── Everything, for the site and the desk ──────────────────────────────

/**
 * The café's facts, shaped for pages and rooms.
 *
 * @param {object} seed - data/seed.json
 * @param {Array} bookings - the bookings as they stand
 * @param {object} [options]
 * @param {string} [options.siteUrl]
 * @param {object} [options.form] - { values, errors } to show in the form
 */
export function viewData(seed, bookings, options = {}) {
  const siteUrl = options.siteUrl || '';
  const sessions = sessionsView(seed, bookings);
  const place = placeJsonLd(seed);
  const events = seed.sessions.map(s => eventJsonLd(seed, siteUrl, s));

  return {
    cafe: { ...seed.cafe },
    venue: {
      ...seed.venue,
      address: `${seed.venue.name}, ${seed.venue.street}, ${seed.venue.town}`,
      where: whereLine(seed),
    },
    next: sessions[0],
    walkIn: walkInView(sessions),
    bring: {
      lamp: bringView(sessions, 'lamp'),
      smallElectrical: bringView(sessions, 'small-electrical'),
      clothing: bringView(sessions, 'clothing'),
    },
    sessions,
    exampleRef: EXAMPLE_REF,
    form: formView(seed, bookings, options.form),
    jsonld: {
      place,
      organization: {
        '@type': 'Organization',
        name: seed.cafe.name,
        url: siteUrl,
        email: seed.cafe.email,
        telephone: seed.cafe.phone,
        location: place,
      },
      nextEvent: events[0],
      events: {
        '@type': 'ItemList',
        itemListElement: events.map((item, i) => ({ '@type': 'ListItem', position: i + 1, item })),
      },
    },
  };
}
