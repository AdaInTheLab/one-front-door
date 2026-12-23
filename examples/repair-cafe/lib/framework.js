/**
 * The one place this example reaches for One Front Door.
 *
 * Inside the framework's repository the example sits two folders below the
 * framework, so it is imported by path. In a project of your own, add
 * `one-front-door` as a dependency and make this file one line:
 *
 *   export * from 'one-front-door';
 *
 * (and change the `bun ../../bin/ofd.js` scripts in package.json to `ofd`).
 * Nothing else in the example knows where the framework lives.
 */
export * from '../../../src/index.js';
