#!/usr/bin/env bun
/**
 * One Front Door — command line
 *
 * Run from the project you want to build (the directory that holds
 * ofd.config.js and src/pages/):
 *
 *   ofd build              build ./dist — exits 1 if the build is blocked
 *   ofd dev [--port 4000]  build, serve ./dist, rebuild on change
 *   ofd audit [--verbose]  audit the pages already in ./dist
 *
 * Inside this repository, or before the package is installed as a
 * dependency, the same commands are `bun <path-to-ofd>/bin/ofd.js <command>`.
 */

const [command, ...rest] = process.argv.slice(2);

const USAGE = `
  One Front Door

  Usage: ofd <command>     (run from your project's directory)

    build                  Build ./dist. Exits 1 if any page fails the
                           habitability audit — and writes nothing.
    dev [--port <n>]       Build, serve ./dist on http://127.0.0.1:4177,
           [--no-watch]    and rebuild when content changes.
    audit [--verbose]      Audit the pages already built in ./dist.
    help                   Show this message.
`;

switch (command) {
  case 'build': {
    const { runBuildCli } = await import('../src/lib/build.js');
    await runBuildCli();
    break;
  }
  case 'dev':
    // The dev server reads its own flags from process.argv and starts on
    // import; the leading "dev" is ignored by its parser.
    await import('../src/lib/dev.js');
    break;
  case 'audit': {
    const { runAuditCli } = await import('../src/lib/audit.js');
    runAuditCli(rest);
    break;
  }
  case undefined:
  case 'help':
  case '--help':
  case '-h':
    console.log(USAGE);
    break;
  default:
    console.error(`\n  ✗ Unknown command: ${command}\n${USAGE}`);
    process.exit(1);
}
