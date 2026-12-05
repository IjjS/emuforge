// How many services Home's "Providers" counts for Amazon Web Services, in the built app served by `bun run serve` in
// front of a real engine and the run's emulator (test-criteria.md, issues 494 and 771, Integration):
// `studio.home-providers-line-counts-services-with-a-screen`.
//
// The check holds neither the names nor the number of the services: it computes the provider line's count from the
// checkout under test, the service folders that hold a `service.json` and a `screens.ts` (`SERVICES_ON_DISK`). Amazon
// Simple Storage Service is named only as the one service whose link is followed. The pages call no AWS operation.

import type { Page, Response } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf, cloudscapeElements, expectInAwsArea, providersSection } from './support/frame';
import { SERVICES_ON_DISK } from './support/home';
import { Lines } from './support/lines';

const S3 = 'Amazon Simple Storage Service';

const S = SERVICES_ON_DISK.length;

/** The visible text of `page`'s element, a no-break space read as a space and runs of white space as one. */
function plain(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

/** Records every script and stylesheet the page receives, by resource type or by content type, with its text. */
function recordAssets(page: Page): { received: { url: string; body: string }[]; settle: () => Promise<void> } {
  const received: { url: string; body: string }[] = [];
  const pending: Promise<unknown>[] = [];
  page.on('response', (response: Response) => {
    const type = response.request().resourceType();
    const contentType = response.headers()['content-type'] ?? '';
    if (type !== 'script' && type !== 'stylesheet' && !/javascript|text\/css/u.test(contentType)) return;
    pending.push(
      response
        .body()
        .then((body) => received.push({ url: response.url(), body: body.toString('utf8') }))
        .catch(() => received.push({ url: response.url(), body: '' })),
    );
  });
  return { received, settle: async () => void (await Promise.all(pending)) };
}

test('studio.home-providers-line-counts-services-with-a-screen', async ({ ctx, page, context }) => {
  await startStack(ctx);
  const lines = new Lines(ctx);
  // Nothing comes from a cache, so the scripts and stylesheets of the fresh load are all observed.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const assets = recordAssets(page);
  await page.goto('/');
  await expect(page.getByText('Connected', { exact: true }), 'both rows "Connected"').toHaveCount(2);

  await lines.line(
    'On that fresh load of `/`, before any link is followed → no script or stylesheet of the AWS area was requested',
    async () => {
      await page.waitForLoadState('networkidle', { timeout: 10_000 });
      await assets.settle();
      expect(assets.received.length, 'scripts and stylesheets received').toBeGreaterThan(0);
      // Every screen of the area is built from Cloudscape, so a file of the area holds a Cloudscape class name.
      const ofArea = assets.received.filter((r) => r.body.includes('awsui_')).map((r) => new URL(r.url).pathname);
      expect(ofArea, 'received with a Cloudscape class name').toEqual([]);
      expect(await cloudscapeElements(page), 'elements with a Cloudscape class').toEqual([]);
    },
  );

  await lines.line(
    'Open `/` → under "Amazon Web Services" in "Providers" the line reads "S services" (S the service folders of the checkout that hold a `screens.ts`, R1), and no text of the section says "Studio screen"; following "Amazon Simple Storage Service" from the section opens the landing page of S3 at `/aws/s3`, whose `h1` is "Amazon Simple Storage Service" (regression, issue 494)',
    async () => {
      const section = providersSection(page);
      await expect(section.getByRole('link', { name: 'Amazon Web Services' })).toBeVisible();
      const text = plain(await section.innerText());
      const line = `${String(S)} ${S === 1 ? 'service' : 'services'}`;
      expect(text, `the section's text holds "${line}"`).toContain(line);
      expect(text, 'the section does not say "Studio screen"').not.toContain('Studio screen');
      await section.getByRole('link', { name: S3, exact: true }).click(ACTION);
      await expect(page).toHaveURL(addressOf('/aws/s3'));
      await expectInAwsArea(page, S3);
    },
  );

  lines.end();
});
