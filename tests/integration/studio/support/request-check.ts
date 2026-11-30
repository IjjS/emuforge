// The contract of a request check (issue 730): a check that calls Studio's own request functions, from the
// checkout's `studio/src`, through an engine of its own, against the run's emulator, with no browser and no Studio
// server.
//
// `test('<check id>', async ({ ctx, studio }) => { ... })` in a `<name>.requests.spec.ts` file directly under
// `tests/integration/studio/`, one `test()` per check, titled with its id (`studio.<service>-request-<slug>`, or
// `studio.request-<slug>` for a check of no service). `test` is the browser checks' (`check.ts`): the same `ctx`
// writes the check's log and verdict and stops what the check started. The `studio` fixture is what a request check
// adds; it offers no page.
//
// A request check
// - calls request functions it got from `studio.load(...)`, with inputs of the shapes the screens give them;
// - asserts the function's result as the screens read it, or its failure (`error.failure`);
// - asks the emulator directly, with its service's direct calls, what it holds after a change;
// - reads from the emulator in the run every value of the emulator's it compares (a code, a marker, a state), and
//   holds none itself;
// - waits only for the outcome of a request or a state the emulator reports, with a bound; it compares no duration.
//
// It never imports a module of `studio/src` statically: `run` reads the imports of the files here as text, and a
// static import would be resolved before the guard of the shared AWS files below.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { EnvError, test as base } from './check';
import { requireRunEmulator } from './emulator';
import { Engine } from './engine';
import { freePort } from './net';
import { asBrowser, loadStudio, type SentRequest } from './studio-source';

export interface StudioCode {
  /** `http://127.0.0.1:<port>`, the engine of this check: the endpoint every request function takes. */
  endpoint: string;
  /** The module at `studio/src/<path>` of the checkout, as it is on disk. */
  load<T = Record<string, unknown>>(path: string): Promise<T>;
  /** Aborted when the check ends. */
  signal: AbortSignal;
  /** The requests Studio's code sent in this check so far. */
  requests: SentRequest[];
}

/** The two variables that keep the SDK's Node configuration from the shared AWS files. */
const SHARED_FILES = ['AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE'] as const;

function under(file: string, folder: string): boolean {
  const relative = path.relative(folder, file);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * The guard of the shared AWS files (root `AGENTS.md`, Safety): Studio's code runs here with the SDK's Node
 * configuration, which reads `~/.aws/config` and `~/.aws/credentials` unless the two variables name other files.
 * `run` sets both, for the stage, to paths that do not exist; this refuses a process started any other way.
 */
function sharedFilesKeptAway(): void {
  if (process.env.AWS_PROFILE !== undefined) throw new EnvError('AWS_PROFILE is set: a request check uses no profile');
  const homes = [process.env.HOME, os.homedir(), '/Users', '/home', '/root'].filter(
    (home): home is string => typeof home === 'string' && home !== '',
  );
  for (const name of SHARED_FILES) {
    const value = process.env[name];
    if (value === undefined || value === '') {
      throw new EnvError(`${name} is not set: a request check must not read the shared AWS files; run it with tests/integration/run`);
    }
    if (!path.isAbsolute(value)) throw new EnvError(`${name} is not an absolute path`);
    if (homes.some((home) => under(value, home))) throw new EnvError(`${name} names a path under a home directory`);
    if (fs.existsSync(value)) throw new EnvError(`${name} names a file that exists`);
  }
}

export const test = base.extend<{ studio: StudioCode }>({
  studio: async ({ ctx }, use) => {
    sharedFilesKeptAway();
    const packages = path.join(ctx.studioDir, 'node_modules');
    if (!fs.existsSync(packages)) throw new Error(`studio packages missing at ${packages}`);
    await requireRunEmulator(ctx);
    // An engine on a port of the check's own: Studio's code keeps its session and its SDK clients per endpoint for
    // the life of the process, and the checks of one file share a process.
    const engine = await Engine.start(ctx, { port: await freePort() });
    const requests: SentRequest[] = [];
    const abort = new AbortController();
    const restore = asBrowser(ctx, engine.url, `http://127.0.0.1:${String(engine.studioPort)}`, requests);
    try {
      await use({
        endpoint: engine.url,
        load: (relative) => loadStudio(ctx, relative),
        signal: abort.signal,
        requests,
      });
    } finally {
      abort.abort();
      restore();
    }
  },
});

export { expect } from '@playwright/test';
