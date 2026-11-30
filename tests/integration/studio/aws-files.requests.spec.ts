// Request check of no service (issue 730, test-criteria.md, `studio.request-reads-no-shared-aws-file`): a process
// that runs request checks cannot read the shared AWS files (root AGENTS.md, Safety; requirement R1.7).
//
// The observable is `sdk_ua_app_id`, a setting of a shared file that the SDK's Node configuration puts into a
// request's `user-agent` as `app/<id>` and that Studio's client factory does not set (issue 730, probe 4: with the
// two variables unset the request carries it). The SDK reads the files once per process, so the check starts a
// second process of the request stage with a `HOME` of its own that holds both files, and reads what that one sent.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from './support/request-check';
import type { SentRequest } from './support/studio-source';

test('studio.request-reads-no-shared-aws-file', async ({ ctx }) => {
  const scratch = path.join(ctx.tmp, `aws-files-${String(process.pid)}`);
  fs.rmSync(scratch, { recursive: true, force: true });
  ctx.own({ dispose: async () => fs.rmSync(scratch, { recursive: true, force: true }) });
  const home = path.join(scratch, 'home');
  fs.mkdirSync(path.join(home, '.aws'), { recursive: true });
  const fromConfig = `emuforge-it-config-${String(process.pid)}`;
  const fromCredentials = `emuforge-it-credentials-${String(process.pid)}`;
  fs.writeFileSync(path.join(home, '.aws', 'config'), `[default]\nsdk_ua_app_id = ${fromConfig}\n`);
  fs.writeFileSync(path.join(home, '.aws', 'credentials'), `[default]\nsdk_ua_app_id = ${fromCredentials}\n`);
  const sentFile = path.join(scratch, 'requests.json');

  // The child is the stage's own kind of process, with the two variables as `run` set them for this one; its
  // verdicts, logs and Playwright output are under the scratch folder, so it touches nothing of the run.
  const child = spawnSync(
    path.join(ctx.studioDir, 'node_modules', '.bin', 'playwright'),
    ['test', '--config', path.join(__dirname, 'requests.config.ts')],
    {
      cwd: ctx.checkout,
      encoding: 'utf8',
      timeout: 90_000,
      env: {
        ...process.env,
        HOME: home,
        EMUFORGE_IT_EMULATOR_HOME: ctx.home,
        EMUFORGE_IT_VERDICTS: path.join(scratch, 'verdicts'),
        EMUFORGE_IT_REQUEST_CHILD: 'aws-files.child.ts',
        EMUFORGE_IT_REQUEST_CHILD_OUT: sentFile,
      },
    },
  );
  ctx.log(`the child process ended with status ${String(child.status)}: ${(child.stdout ?? '').trim().slice(-600)}`);
  expect(child.status, 'the second process of the request stage ended well').toBe(0);

  const sent = JSON.parse(fs.readFileSync(sentFile, 'utf8')) as SentRequest[];
  const lists = sent.filter((r) => r.method === 'GET' && /\/functions\/?(\?|$)/.test(r.path));
  expect(lists.length, 'the ListFunctions request the child sent').toBeGreaterThan(0);
  for (const request of lists) {
    expect(request.status, `${request.method} ${request.path} was answered`).toBe(200);
    expect(request.userAgent, 'the request has a user-agent').not.toBeNull();
    expect(request.userAgent, "the user-agent is without the id of the home's .aws/config").not.toContain(fromConfig);
    expect(request.userAgent, "the user-agent is without the id of the home's .aws/credentials").not.toContain(
      fromCredentials,
    );
  }
});
