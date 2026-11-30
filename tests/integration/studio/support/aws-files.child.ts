// The one test of the process `studio.request-reads-no-shared-aws-file` starts (`aws-files.requests.spec.ts`): no
// check of the run and no manifest id. `requests.config.ts` runs this file alone when `EMUFORGE_IT_REQUEST_CHILD`
// names it. The process has a `HOME` of the check's own whose `.aws/config` and `.aws/credentials` each hold a
// setting that would show in a request; it calls one request function of Studio's and writes what it sent to the
// file `EMUFORGE_IT_REQUEST_CHILD_OUT` names. Its verdicts, logs and output folder are the check's scratch folder's.

import fs from 'node:fs';

import { test } from './request-check';

const LAMBDA_API = 'providers/aws/area/services/lambda/api.ts';

test('aws-files child', async ({ studio }) => {
  const out = process.env.EMUFORGE_IT_REQUEST_CHILD_OUT;
  if (!out) throw new Error('EMUFORGE_IT_REQUEST_CHILD_OUT is not set');
  const api = await studio.load<{
    listFunctions(endpoint: string, input: { pageSize: number }, signal: AbortSignal): Promise<unknown>;
  }>(LAMBDA_API);
  await api.listFunctions(studio.endpoint, { pageSize: 10 }, studio.signal);
  fs.writeFileSync(out, JSON.stringify(studio.requests));
});
