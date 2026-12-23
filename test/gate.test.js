/**
 * The habitability gate, end to end, on a real project directory.
 *
 * test/fixtures/unlabelled-form is a site with one good page and one page
 * that breaks two rules. The build must refuse the whole site, name the
 * offending page, say what is wrong with it, and write nothing.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'fs';
import { join, resolve } from 'path';
import { build, BuildError } from '../src/index.js';

const FIXTURE = resolve(import.meta.dir, 'fixtures', 'unlabelled-form');
const OFD = resolve(import.meta.dir, '..', 'bin', 'ofd.js');

describe('the gate, on an intentionally invalid site', () => {
  test('build() is blocked, and the error names the page and what to change', async () => {
    let message = '';
    try {
      await build({ projectRoot: FIXTURE, quiet: true });
    } catch (err) {
      expect(err).toBeInstanceOf(BuildError);
      message = err.message;
    }
    expect(message).toContain('Habitability audit failed for');
    expect(message).toContain(join('src', 'pages', 'signup.md'));
    // ...and only that page: the good page is not reported.
    expect(message).not.toContain('index.md');

    expect(message).toContain('✗ form-labels: 3 form control(s) with no label');
    expect(message).toContain('<input name="email">');
    expect(message).toContain('<select name="frequency">');
    expect(message).toContain('<button type="submit">');
    expect(message).toContain('<label for=');
    expect(message).toContain('✗ image-alt: 1 image(s)');
    expect(message).toContain('<img src="/envelope.png">');

    expect(message).toContain('Build blocked');
    expect(message).toContain('Nothing was written');
    expect(existsSync(join(FIXTURE, 'dist'))).toBe(false);
  });

  test('`ofd build` exits 1 and prints the same report', () => {
    const run = Bun.spawnSync(['bun', OFD, 'build'], { cwd: FIXTURE, stdout: 'pipe', stderr: 'pipe' });
    expect(run.exitCode).toBe(1);
    const stderr = run.stderr.toString();
    expect(stderr).toContain(join('src', 'pages', 'signup.md'));
    expect(stderr).toContain('form-labels');
    expect(existsSync(join(FIXTURE, 'dist'))).toBe(false);
  });
});

describe('the ofd command', () => {
  test('prints usage, and refuses a command it does not know', () => {
    const help = Bun.spawnSync(['bun', OFD, 'help'], { stdout: 'pipe', stderr: 'pipe' });
    expect(help.exitCode).toBe(0);
    expect(help.stdout.toString()).toContain('ofd <command>');

    const unknown = Bun.spawnSync(['bun', OFD, 'deploy'], { stdout: 'pipe', stderr: 'pipe' });
    expect(unknown.exitCode).toBe(1);
    expect(unknown.stderr.toString()).toContain('Unknown command: deploy');
  });
});
