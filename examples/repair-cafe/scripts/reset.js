#!/usr/bin/env bun
/**
 * Put the fictional bookings back to a known starting point.
 *
 *   bun run reset            the seed: data/seed.json as written
 *   bun run reset full       the first session has no bookable slots left
 *   bun run reset broken     the desk can't save bookings (a bad day)
 *
 * Safe to run while the booking desk is running: it reads the bookings
 * afresh on every request.
 */

import { join } from 'path';
import seed from '../data/seed.json';
import { SCENARIOS, dateLong } from '../lib/cafe.js';
import { createStore } from '../lib/store.js';

const scenario = process.argv[2] || 'seed';
if (!SCENARIOS.includes(scenario)) {
  console.error(`\n  ✗ Unknown scenario "${scenario}". Choose one of: ${SCENARIOS.join(', ')}.\n`);
  process.exit(1);
}

const file = process.env.CAFE_BOOKINGS || join(import.meta.dir, '..', 'data', 'bookings.json');
const state = createStore(file, seed).reset(scenario);

console.log(`\n  ✓ Bookings reset to "${scenario}" (${state.bookings.length} fictional bookings).`);
for (const session of seed.sessions) {
  const taken = state.bookings.filter(b => b.session === session.id).length;
  console.log(`    ${dateLong(session.id)}: ${session.slots.length - taken} of ${session.slots.length} slots free`);
}
if (state.failSaves) console.log('    Saving is switched off: every booking attempt will fail.');
console.log('');
