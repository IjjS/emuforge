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
// Each check's engine is on a port no earlier engine of the process had (issue 765, `request-engine.ts`), so Studio's
// code holds no session for the check's endpoint when the check begins.
//
// It never imports a module of `studio/src` statically: `run` reads the imports of the files here as text, and a
// static import would be resolved before the guard of the shared AWS files (`request-engine.ts`).
//
// A check labelled `own-emulator` (it changes something an account has one of) takes no `studio` fixture: it calls
// `ownEmulatorStudio(ctx)`, which gives the same `StudioCode` in front of an emulator of the check's own.

import { test as base, type Ctx } from './check';
import { OwnEmulator } from './emulator';
import { requestEngine } from './request-engine';
import { loadStudio, type SentRequest } from './studio-source';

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

export const test = base.extend<{ studio: StudioCode }>({
  studio: async ({ ctx }, use) => {
    // An engine on a port no earlier engine of the process had (`request-engine.ts`): Studio's code keeps its
    // session and its SDK clients per endpoint for the life of the process, and the checks of every
    // `*.requests.spec.ts` file share one process. Its guards (the shared AWS files, Studio's packages, the run's
    // emulator) run first. `fetch` is restored and the engine stopped by the check's own end, so a failure to stop
    // is a `cleanup: ...` line of the log, not an error of the check.
    const engine = await requestEngine(ctx);
    const abort = new AbortController();
    try {
      await use({
        endpoint: engine.endpoint,
        load: (relative) => loadStudio(ctx, relative),
        signal: abort.signal,
        requests: engine.requests,
      });
    } finally {
      abort.abort();
    }
  },
});

export { expect } from '@playwright/test';

/**
 * The `studio` of a check labelled `own-emulator`: an emulator of the check's own, and an engine for Studio's code in
 * front of it, set up as the `studio` fixture's (`requestEngine`). Everything is stopped when the check ends, the
 * signal aborted first; `emulatorPort` is the port of that emulator, where the check's direct calls go.
 */
export async function ownEmulatorStudio(ctx: Ctx): Promise<{ studio: StudioCode; emulatorPort: number }> {
  const emulator = await OwnEmulator.start(ctx);
  const engine = await requestEngine(ctx, { emulatorPort: emulator.port });
  const abort = new AbortController();
  ctx.own({ dispose: async () => abort.abort() });
  return {
    studio: {
      endpoint: engine.endpoint,
      load: (relative) => loadStudio(ctx, relative),
      signal: abort.signal,
      requests: engine.requests,
    },
    emulatorPort: emulator.port,
  };
}
