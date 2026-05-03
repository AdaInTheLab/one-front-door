/**
 * One Front Door — Dev Server
 *
 * Runs a build, then serves the resulting dist/ on a local port.
 * Simple and predictable: you see exactly what a visitor would see,
 * absolute paths and all (/style.css, /favicon.png, etc. resolve
 * correctly instead of breaking under file:// protocol).
 *
 * Usage:
 *   bun run dev                   # port 4177
 *   bun run dev -- --port 4000    # custom port
 *
 * No hot reload in this version — re-run to rebuild. Watch/reload
 * can arrive in a future milestone.
 */

import { existsSync, readFileSync, statSync } from 'fs';
import { join, resolve, extname } from 'path';

const PROJECT_ROOT = process.cwd();
const DIST = join(PROJECT_ROOT, 'dist');

// Content-type lookup for the extensions we actually serve.
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml':  'application/xml; charset=utf-8',
  '.txt':  'text/plain; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
  '.ttf':  'font/ttf',
};

function parseArgs(argv) {
  const args = { port: 4177 };
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--port' || argv[i] === '-p') && argv[i + 1]) {
      args.port = parseInt(argv[i + 1], 10);
      i++;
    }
  }
  return args;
}

async function runBuild() {
  console.log('▸ Building before serving...\n');
  // Run the build in-process so output is captured and sequencing is clean.
  // The build script exits on fatal error; if it succeeds, control returns here.
  await import('./build.js');
}

function resolveRequestPath(urlPath) {
  // Strip query string, decode, normalize.
  const clean = decodeURIComponent(urlPath.split('?')[0]);

  // Directory requests ("/", "/docs/") get the directory's index.html
  let candidate = clean.endsWith('/') ? clean + 'index.html' : clean;

  // "/foo" (no extension) — try "/foo/index.html" first, fall back to "/foo.html"
  if (!extname(candidate)) {
    const dirIndex = join(DIST, candidate, 'index.html');
    if (existsSync(dirIndex)) return dirIndex;
    candidate = candidate + '.html';
  }

  const full = join(DIST, candidate);
  // Guard against path escapes (../../ and friends)
  if (!full.startsWith(DIST)) return null;
  if (!existsSync(full)) return null;
  if (!statSync(full).isFile()) return null;
  return full;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderNotFound(pathname) {
  const path = escapeHtml(pathname);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="This path does not exist in the built One Front Door site.">
  <title>Not found - One Front Door</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <a href="#main" class="skip-link">Skip to main content</a>
  <header role="banner">
    <nav aria-label="Primary navigation">
      <a href="/" class="nav-home">The Human Pattern Lab</a>
      <ul>
        <li><a href="/">Front Door</a></li>
        <li><a href="/docs">Docs</a></li>
        <li><a href="/research/one-front-door">One Front Door</a></li>
      </ul>
    </nav>
  </header>
  <main id="main" class="not-found-page">
    <p class="not-found-kicker">404</p>
    <h1>Not found</h1>
    <section class="not-found-panel" aria-labelledby="not-found-heading">
      <h2 id="not-found-heading">No room at this address</h2>
      <p>The dev server looked for <code>${path}</code> under <code>dist/</code>, but there is no matching file.</p>
      <p>This can happen when a page has not been authored yet, a route moved, or an optional artifact like <code>rss.xml</code> was not generated for this build.</p>
      <p class="not-found-actions">
        <a href="/">Back to the front door</a>
        <a href="/docs">Browse docs</a>
      </p>
    </section>
  </main>
  <footer>
    <p class="quiet">One Front Door keeps missing paths visible instead of pretending the hallway continues.</p>
  </footer>
</body>
</html>`;
}

async function main() {
  const { port } = parseArgs(process.argv.slice(2));

  await runBuild();

  if (!existsSync(DIST)) {
    console.error(`\n  ✗ No dist/ directory at ${DIST}. Did the build fail?\n`);
    process.exit(1);
  }

  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    fetch(req) {
      const url = new URL(req.url);
      const filePath = resolveRequestPath(url.pathname);

      if (!filePath) {
        return new Response(
          renderNotFound(url.pathname),
          { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }

      const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
      return new Response(readFileSync(filePath), {
        headers: {
          'Content-Type': type,
          'Cache-Control': 'no-cache',
        },
      });
    },
  });

  console.log('');
  console.log(`▸ Serving dist/ at http://127.0.0.1:${server.port}/`);
  console.log(`  Press Ctrl+C to stop.\n`);
}

main();
