/**
 * One Front Door — Dev Server
 *
 * Runs a build, serves the resulting dist/ on a local port, and rebuilds
 * whenever the project's content, config, rooms, layout, or public assets
 * change. Simple and predictable: you see exactly what a visitor would
 * see, absolute paths and all (/style.css, /favicon.png, etc. resolve
 * correctly instead of breaking under file:// protocol).
 *
 * Usage:
 *   bun run dev                   # port 4177, rebuild on change
 *   bun run dev -- --port 4000    # custom port
 *   bun run dev -- --no-watch     # build once, then just serve
 *
 * A rebuild that fails leaves the last good dist/ in place — the build
 * writes nothing unless every page passes — and prints what to fix.
 * Refresh the browser after a rebuild; pages are served as built, with
 * no reload script injected into them.
 */

import { existsSync, readFileSync, statSync, watch } from 'fs';
import { join, resolve, extname, sep } from 'path';
import { escapeHtml } from './util.js';

const PROJECT_ROOT = process.cwd();
const DIST = join(PROJECT_ROOT, 'dist');
const BUILD_SCRIPT = join(import.meta.dir, 'build.js');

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
  const args = { port: 4177, watch: true };
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--port' || argv[i] === '-p') && argv[i + 1]) {
      const port = Number.parseInt(argv[i + 1], 10);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error(`\n  ✗ Invalid port: ${argv[i + 1]}\n`);
        process.exit(1);
      }
      args.port = port;
      i++;
    } else if (argv[i] === '--no-watch') {
      args.watch = false;
    }
  }
  return args;
}

/**
 * Run the build in a child process and wait for it to finish.
 *
 * A child process (rather than calling build() here) means every rebuild
 * starts clean: ofd.config.js and anything it imports are read fresh, and
 * a blocked build can't take the server down with it.
 *
 * Resolves to { ok, watchPaths } — watchPaths is what the build reported
 * reading from, or null if it failed before it could say.
 */
async function runBuild() {
  let watchPaths = null;
  const child = Bun.spawn([process.execPath, BUILD_SCRIPT], {
    cwd: PROJECT_ROOT,
    stdio: ['ignore', 'inherit', 'inherit'],
    ipc(message) {
      if (message && message.type === 'ofd:built' && Array.isArray(message.watchPaths)) {
        watchPaths = message.watchPaths;
      }
    },
  });
  const code = await child.exited;
  return { ok: code === 0, watchPaths };
}

/**
 * Watch the build's inputs and rebuild when they change. The set of
 * inputs can itself change (a new content root in the config), so the
 * watchers are refreshed after every successful build.
 */
function startWatching(initialPaths, hadGoodBuild) {
  // Before the first successful build, watch the conventional locations.
  const fallback = ['ofd.config.js', 'src', 'public']
    .map(p => join(PROJECT_ROOT, p))
    .filter(p => existsSync(p));

  let watchers = [];
  let timer = null;
  let building = false;
  let queued = false;

  const watchAll = (paths) => {
    for (const w of watchers) w.close();
    watchers = [];
    for (const path of paths) {
      try {
        const recursive = statSync(path).isDirectory();
        watchers.push(watch(path, { recursive }, schedule));
      } catch {
        // A path that vanished between build and watch is not worth dying for.
      }
    }
  };

  const rebuild = async () => {
    if (building) {
      queued = true;
      return;
    }
    building = true;
    console.log('▸ Change detected — rebuilding...');
    const { ok, watchPaths } = await runBuild();
    if (ok) hadGoodBuild = true;
    if (ok && watchPaths) watchAll(watchPaths);
    if (!ok) {
      console.log(hadGoodBuild
        ? '▸ Still serving the last successful build.\n'
        : '▸ Still blocked — nothing to serve yet.\n');
    }
    building = false;
    if (queued) {
      queued = false;
      schedule();
    }
  };

  // Editors save in bursts (write, rename, touch) — wait for quiet.
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 150);
  }

  watchAll(initialPaths && initialPaths.length > 0 ? initialPaths : fallback);
}

/**
 * Map a request path to a file under dist/, or null if there isn't one.
 */
function resolveRequestPath(pathname) {
  let clean;
  try {
    clean = decodeURIComponent(pathname);
  } catch {
    return null; // malformed percent-encoding
  }

  // Directory requests ("/", "/docs/") get the directory's index.html
  let candidate = clean.endsWith('/') ? clean + 'index.html' : clean;

  // "/foo" (no extension) — try "/foo/index.html" first, fall back to "/foo.html"
  if (!extname(candidate)) {
    const dirIndex = resolve(DIST, '.' + candidate, 'index.html');
    if (isServable(dirIndex)) return dirIndex;
    candidate = candidate + '.html';
  }

  const full = resolve(DIST, '.' + candidate);
  return isServable(full) ? full : null;
}

function isServable(full) {
  // Guard against path escapes (../../ and friends)
  if (!full.startsWith(DIST + sep)) return false;
  try {
    return statSync(full).isFile();
  } catch {
    return false;
  }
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
      <a href="/" class="nav-home">Front door</a>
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
        <a href="/llms.txt">Read the lobby map (llms.txt)</a>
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
  const args = parseArgs(process.argv.slice(2));

  console.log('▸ Building before serving...');
  const { ok, watchPaths } = await runBuild();

  if (!ok && !args.watch) {
    process.exit(1);
  }
  if (!ok) {
    console.log('▸ The build is blocked. Fix the errors above and save — the server will rebuild.\n');
  }

  let server;
  try {
    server = Bun.serve({
      port: args.port,
      hostname: '127.0.0.1',
      fetch(req) {
        const url = new URL(req.url);
        const filePath = resolveRequestPath(url.pathname);

        if (!filePath) {
          // The site's own not-found page (src/pages/404.md) if it built
          // one; otherwise the dev server's.
          const own = join(DIST, '404.html');
          return new Response(
            existsSync(own) ? readFileSync(own) : renderNotFound(url.pathname),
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
  } catch (err) {
    console.error(`\n  ✗ Could not start the server on port ${args.port}: ${err.message}\n`);
    process.exit(1);
  }

  if (args.watch) startWatching(watchPaths, ok);

  console.log(`▸ Serving dist/ at http://127.0.0.1:${server.port}/`);
  console.log(args.watch
    ? '  Watching for changes. Press Ctrl+C to stop.\n'
    : '  Press Ctrl+C to stop.\n');
}

main();
