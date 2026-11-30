// Playwright configuration of the request checks (issue 730). `tests/integration/run` runs it in a stage of its own,
// between the engine checks and the browser checks, with
// `studio/node_modules/.bin/playwright test --config tests/integration/studio/requests.config.ts`, the same
// `EMUFORGE_IT_*` variables and `NODE_PATH` as the browser checks, and `AWS_CONFIG_FILE` and
// `AWS_SHARED_CREDENTIALS_FILE` set to paths that do not exist. A request check is a `*.requests.spec.ts` file
// directly in this folder; it starts no browser and no Studio server (`support/request-check.ts`), so this
// configuration names no browser, no base address and no project. Checks run one at a time.
//
// `EMUFORGE_IT_REQUEST_CHILD` is set by one check alone (`studio.request-reads-no-shared-aws-file`) for the process
// it starts: the configuration then runs that one support file, which is no check of the run.

import { defineConfig } from '@playwright/test';
import path from 'node:path';

const verdicts = process.env.EMUFORGE_IT_VERDICTS;
const out = verdicts ? path.dirname(path.resolve(verdicts)) : path.resolve(__dirname, '..', '..', '..', 'output');
const child = process.env.EMUFORGE_IT_REQUEST_CHILD;

export default defineConfig({
  testDir: child ? path.join(__dirname, 'support') : __dirname,
  testMatch: child ? path.basename(child) : '*.requests.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  // A guard against waiting for ever, never a condition: a check waits for a request's outcome or a state the
  // emulator reports, each with its own bound.
  timeout: 120_000,
  outputDir: path.join(out, 'playwright-requests'),
  reporter: [[path.join(__dirname, 'support', 'reporter.ts')]],
});
