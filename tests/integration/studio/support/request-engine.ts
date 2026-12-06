// The engine of one request check (issue 765): the setup the `studio` fixture of `request-check.ts` runs, and a
// check of no service may run itself.
//
// Studio's code keeps one engine session per endpoint for the life of the process, and drops it only when an engine
// refuses it; the checks of every `*.requests.spec.ts` file run in one process. A port the OS hands out is free now,
// but may be one an earlier check's engine of the process had and stopped: Studio would then send that engine's
// session to the new one, which refuses it (`401 SessionInvalid`), and a single-attempt write fails on it. So the
// port of each engine set up here is decided by a record of every port this function handed out in the process:
// a port in the record is never handed out again, nor the run's emulator, engine or Studio port.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { EnvError, type Ctx } from './check';
import { requireRunEmulator } from './emulator';
import { Engine } from './engine';
import { freePort } from './net';
import { asBrowser, type SentRequest } from './studio-source';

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

export interface RequestEngineOptions {
  /** Where candidate ports come from; default `freePort`, the OS's. */
  ports?: () => Promise<number>;
  /** The emulator the engine talks to; default the run's. A check labelled `own-emulator` gives its own. */
  emulatorPort?: number;
}

export interface RequestEngine {
  /** `http://127.0.0.1:<port>`: the endpoint every request function takes. */
  endpoint: string;
  port: number;
  /** The requests Studio's code sent to this engine so far. */
  requests: SentRequest[];
  /** Restores `fetch`, then stops the engine; a second call does nothing. */
  stop(): Promise<void>;
}

/** Every port `requestEngine` handed out in this process. A port never leaves it. */
const handedOut = new Set<number>();

/** How many candidate ports are drawn before giving up. */
const DRAWS = 20;

async function choosePort(ctx: Ctx, ports: () => Promise<number>): Promise<{ port: number; refused: number[] }> {
  const run = [ctx.emulatorPort, ctx.enginePort, ctx.studioPort];
  const refused: number[] = [];
  for (let i = 0; i < DRAWS; i++) {
    const port = await ports();
    if (handedOut.has(port) || run.includes(port)) {
      refused.push(port);
      continue;
    }
    handedOut.add(port);
    return { port, refused };
  }
  throw new EnvError(`no loopback port outside the request engines' record after ${String(DRAWS)} draws`);
}

/**
 * Starts an engine for Studio's code on a port no earlier `requestEngine` of the process had, and points `fetch` at
 * it as a page of the run's Studio origin would (`asBrowser`). The engine is owned by `ctx`, and `fetch` is restored
 * when the check ends if the check did not call `stop`.
 */
export async function requestEngine(ctx: Ctx, options: RequestEngineOptions = {}): Promise<RequestEngine> {
  sharedFilesKeptAway();
  const packages = path.join(ctx.studioDir, 'node_modules');
  if (!fs.existsSync(packages)) throw new Error(`studio packages missing at ${packages}`);
  await requireRunEmulator(ctx);
  const { port, refused } = await choosePort(ctx, options.ports ?? freePort);
  ctx.log(
    `request engine on 127.0.0.1:${String(port)} (ports refused by the record: ${
      refused.length > 0 ? refused.join(', ') : 'none'
    })`,
  );
  const engine = await Engine.start(ctx, {
    port,
    ...(options.emulatorPort === undefined ? {} : { emulatorPort: options.emulatorPort }),
  });
  const requests: SentRequest[] = [];
  const restoreFetch = asBrowser(ctx, engine.url, `http://127.0.0.1:${String(engine.studioPort)}`, requests);
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    restoreFetch();
  };
  // Registered after the engine, so it runs before the engine's own disposal.
  ctx.own({ dispose: async () => restore() });
  let stopped = false;
  return {
    endpoint: engine.url,
    port,
    requests,
    async stop() {
      if (stopped) return;
      stopped = true;
      restore();
      await engine.stop();
    },
  };
}
