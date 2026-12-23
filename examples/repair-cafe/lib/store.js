/**
 * Alderbank Repair Café — where bookings are kept.
 *
 * One JSON file, read and written whole on every request. That is slow and
 * it is exactly right for a demonstration: `bun run reset` can put the file
 * back while the booking desk is running, and the next page shows it.
 *
 * The file is created from the seed the first time it is needed.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { scenarioState } from './cafe.js';

export function createStore(file, seed) {
  const write = (state) => {
    mkdirSync(dirname(file), { recursive: true });
    // Write beside the file, then swap it in, so a reader never sees half.
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(state, null, 2) + '\n');
    renameSync(temp, file);
  };

  return {
    file,

    read() {
      if (!existsSync(file)) write(scenarioState(seed, 'seed'));
      const state = JSON.parse(readFileSync(file, 'utf-8'));
      if (!Array.isArray(state.bookings)) {
        throw new Error(`${file} has no list of bookings — run \`bun run reset\`.`);
      }
      return state;
    },

    /** Save the bookings. Throws when the scenario says saving is broken. */
    write(state) {
      if (state.failSaves) throw new Error('Saving is switched off (the "broken" scenario).');
      write(state);
    },

    /** Put the bookings back to a known starting point. */
    reset(scenario = 'seed') {
      const state = scenarioState(seed, scenario);
      write(state);
      return state;
    },
  };
}
