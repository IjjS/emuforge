// A service's landing page and the side navigation's mark, in the built app served by `bun run serve`, in front of a
// real engine started for that Studio and an emulator (test-criteria.md, issue 699, Integration; requirement R1 to
// R6): the page at a service's route that leads to the service's parts, that every service which declares an
// introduction has one with exactly its parts, that the page calls no operation, and that an entry without a screen
// is told apart in the side navigation by a mark, its words shown on hover and on focus.
//
// `studio.aws-landing-leads-to-the-parts-of-a-service`, `studio.aws-landing-every-declared-service-has-its-parts`,
// `studio.aws-landing-calls-nothing`, `studio.aws-navigation-marks-entries-without-a-screen`.
//
// These are checks of the area's own page and frame, shared by every service: they carry no `service` in the manifest
// and import no service's support. The one resource a line asks for, a queue, is made with a direct call of the
// shared support (`directSqs`) under the check's own prefix `<prefix>` and deleted when the check ends. The words of
// the lists the lines lead to (the queue list's search field, its `h1`) are the lines' own and held here.
//
// The services, their introductions and their lists' paths: `support/aws-landing.ts` (the requirement's tables). The
// side navigation and the inventory: `support/aws-entries.ts`.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';

import { expect, NO_SCREEN_SERVICE, startStack, test } from './support';
import { ABOUT_CONTROL, connectedAt, crumbLink, emulatorLine, expectLine, noticeParts } from './support/aws-area';
import { directSqs, shown } from './support/aws-clients-general';
import {
  acrossStatement,
  currentOf,
  INVENTORY,
  inventoryLinks,
  navigationLink,
  navigationTree,
  openEverySection,
  statement,
} from './support/aws-entries';
import {
  describedBy,
  expectLanding,
  introduction,
  labelsByRoute,
  LANDING_SERVICES,
  landingGroups,
  landingPart,
  landingParts,
  movePointerTo,
  navigationHeader,
  NO_SCREEN_YET,
  RESOURCE_KINDS,
} from './support/aws-landing';
import type { Ctx } from './support/check';
import { expectTarget } from './support/focus';
import { ACTION, addressOf, expectHome, expectNoScreenYet, heading, providersSection } from './support/frame';
import { markPage, stillSamePage } from './support/home';
import { Lines } from './support/lines';
import { actions, crumbTrail } from './support/no-screen-part';
import { checkPrefix, isListBuckets } from './support/service-screens';
import { Traffic } from './support/traffic';

const SQS = LANDING_SERVICES.sqs;
const EC2 = LANDING_SERVICES.ec2;
const S3 = LANDING_SERVICES.s3;

/** The labels the lines name, as `service.json` holds them and Home lists them. */
const SQS_LABEL = 'Amazon Simple Queue Service';
const EC2_LABEL = 'Amazon Elastic Compute Cloud';

/** SQS's parts (requirement R3.1 and the inventory). */
const QUEUES = { text: 'Queues', href: '/aws/sqs/queues' };
const MOVE_TASKS = { text: 'Message move tasks', href: '/aws/sqs/message-move-tasks' };

/** EC2's groups, in order, and its sub-service without a screen. */
const EC2_GROUPS = ['Amazon EC2', 'Elastic Load Balancing', 'Classic Load Balancing', 'EC2 Auto Scaling'];
const ELB = { text: 'Elastic Load Balancing', href: '/aws/ec2/elastic-load-balancing' };

/** The search field of the queue list. */
const QUEUE_SEARCH = 'Search by name prefix';

/** The rows of the page's table, by Cloudscape's own selector. */
const TABLE_ROWS = createWrapper().findTable().findRows().toSelector();

/** A pair of text and address, as one string to compare lists by. */
const pair = (link: { text: string; href: string }) => `${link.text} → ${link.href}`;

/** The entries of `list` that are in it more than once. */
const twice = (list: string[]) => [...new Set(list.filter((entry, at) => list.indexOf(entry) !== at))];

/** Makes the queue `name` with a direct call and registers its deletion for the check's end. */
async function queueMadeDirectly(ctx: Ctx, port: number, name: string): Promise<void> {
  const made = await directSqs(ctx, port, 'CreateQueue', { QueueName: name });
  if ('error' in made || made.status !== 200) throw new Error(`direct CreateQueue ${name}: ${shown(made)}`);
  const url = (JSON.parse(made.body) as { QueueUrl?: string }).QueueUrl;
  if (typeof url !== 'string') throw new Error(`direct CreateQueue ${name} returned no QueueUrl`);
  ctx.own({
    dispose: async () => {
      const deleted = await directSqs(ctx, port, 'DeleteQueue', { QueueUrl: url });
      ctx.log(`cleanup: direct DeleteQueue ${name}: ${shown(deleted)}`);
    },
  });
}

/** Opens Home and follows the link `label` of its "Providers". */
async function fromHome(page: Page, label: string): Promise<void> {
  await page.goto('/');
  await expectHome(page);
  await providersSection(page).getByRole('link', { name: label, exact: true }).click(ACTION);
}

/**
 * With the keyboard alone, moves focus forward from where it is to the part at `href`: Tab, at most as many times as
 * the page has parts and two more (the bound is a number of stops, never a time).
 */
async function tabToPart(page: Page, href: string): Promise<void> {
  const part = landingPart(page, href);
  const focused = () => part.evaluate((el) => el === document.activeElement);
  const most = (await landingParts(page)).length + 2;
  for (let pressed = 0; pressed < most && !(await focused()); pressed++) await page.keyboard.press('Tab');
  await expect(part, `focus is on the part at ${href}`).toBeFocused();
}

// ---------------------------------------------------------------------------------------------------------------

test('studio.aws-landing-leads-to-the-parts-of-a-service', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const lines = new Lines(ctx);
  const name = `${checkPrefix(ctx, 'landing-leads')}-q`;
  await queueMadeDirectly(ctx, stack.emulatorPort, name);

  await lines.line(
    'On Home choose "Amazon Simple Queue Service" → the address is `/aws/sqs`; the `h1` is "Amazon Simple Queue Service"; the crumbs are "EmuForge", "AWS", "SQS", the last no link; the page shows "Queues that hold messages until a consumer receives them." and, under "Resource kinds", the links "Queues" and "Message move tasks", the second told apart by "No screen yet" (its text or its accessible description) and the first not; the emulator line is shown, and neither the local-emulator notice nor "About the local emulator"',
    async () => {
      await fromHome(page, SQS_LABEL);
      await expectLanding(page, SQS.route, SQS_LABEL);
      await expect
        .poll(() => crumbTrail(page), { message: 'the crumbs EmuForge > AWS > SQS, the last no link', ...ACTION })
        .toEqual([
          expect.objectContaining({ text: 'EmuForge', href: '/' }),
          expect.objectContaining({ text: 'AWS', href: '/aws' }),
          { text: 'SQS', href: null, current: true },
        ]);
      await expect(introduction(page, SQS.introduction), 'the introduction').toBeVisible();
      expect(
        (await landingParts(page)).map((part) => ({ text: part.text, href: part.href })),
        `the links under "${RESOURCE_KINDS}"`,
      ).toEqual([QUEUES, MOVE_TASKS]);
      await expect(landingPart(page, MOVE_TASKS.href), '"Message move tasks" is told apart').toHaveAccessibleDescription(
        NO_SCREEN_YET,
      );
      await expect(landingPart(page, QUEUES.href), '"Queues" is not').toHaveAccessibleDescription('');
      await expect(emulatorLine(page), 'the emulator line').toBeVisible();
      expect(await noticeParts(page), 'no local-emulator notice and no "About the local emulator"').toEqual({
        notices: 0,
        about: 0,
      });
    },
  );

  await lines.line(
    'Choose "Queues" → the address is `/aws/sqs/queues`, the `h1` is "Queues", the row `<prefix>-q` is listed, the document was not reloaded and focus is on the content target named "Queues"',
    async () => {
      await fromHome(page, SQS_LABEL);
      await expectLanding(page, SQS.route, SQS_LABEL);
      await markPage(page);
      await landingPart(page, QUEUES.href).click(ACTION);
      await expect(page).toHaveURL(addressOf(QUEUES.href));
      await expect(heading(page, 'Queues'), 'the h1 "Queues"').toBeVisible();
      await expectTarget(page, 'Queues', ABOUT_CONTROL);
      expect(await stillSamePage(page), 'no document was loaded').toBe(true);
      // Other checks hold queues on the run's emulator: the list is narrowed to the check's own prefix.
      await page.getByRole('searchbox', { name: QUEUE_SEARCH, exact: true }).fill(name, ACTION);
      await expect(
        page.locator(TABLE_ROWS).getByRole('link', { name, exact: true }),
        `the row ${name} is listed`,
      ).toBeVisible();
    },
  );

  await lines.line(
    'In the crumbs choose "SQS" → the landing page again; with the keyboard alone move focus to "Message move tasks" and press Enter → the address is `/aws/sqs/message-move-tasks`, the `h1` is "Message move tasks", and its first action is "Go to Queues", to `/aws/sqs/queues` (the entry its `shownIn` names, unchanged)',
    async () => {
      await page.goto(QUEUES.href);
      await expect(heading(page, 'Queues'), 'the h1 "Queues"').toBeVisible();
      await crumbLink(page, 'SQS').click(ACTION);
      await expectLanding(page, SQS.route, SQS_LABEL);
      await tabToPart(page, MOVE_TASKS.href);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(addressOf(MOVE_TASKS.href));
      await expect(heading(page, MOVE_TASKS.text), `the h1 "${MOVE_TASKS.text}"`).toBeVisible();
      await expect
        .poll(async () => (await actions(page))[0] ?? null, { message: 'the first action', ...ACTION })
        .toEqual({ name: 'Go to Queues', href: QUEUES.href });
    },
  );

  await lines.line(
    'Open `/aws/ec2` → under "Resource kinds" the group names "Amazon EC2", "Elastic Load Balancing", "Classic Load Balancing" and "EC2 Auto Scaling" in that order; the sub-service "Elastic Load Balancing" is a link to its own path in its group; inside "Amazon EC2" every part with a screen comes before every part without one; the side navigation\'s header "EC2" leads to `/aws/ec2` and is the navigation\'s current link, and no entry is current',
    async () => {
      await page.goto(EC2.route);
      await expectLanding(page, EC2.route, EC2_LABEL);
      expect(await landingGroups(page), 'the group names, in order').toEqual(EC2_GROUPS);
      const parts = await landingParts(page);
      expect(
        parts.filter((part) => part.href === ELB.href).map((part) => ({ text: part.text, group: part.group })),
        'the sub-service is a link to its own path, in its group',
      ).toEqual([{ text: ELB.text, group: ELB.text }]);
      const first = parts.filter((part) => part.group === EC2_GROUPS[0]).map((part) => part.description);
      ctx.log(`"${EC2_GROUPS[0]}": ${String(first.length)} parts, ${String(first.indexOf(NO_SCREEN_YET))} with a screen`);
      expect(first, 'the group has parts with a screen and parts without').toEqual(
        expect.arrayContaining(['', NO_SCREEN_YET]),
      );
      expect(
        first.slice(first.indexOf(NO_SCREEN_YET)).filter((description) => description !== NO_SCREEN_YET),
        'no part with a screen comes after a part without one',
      ).toEqual([]);
      const header = navigationHeader(page);
      await expect(header, 'the navigation header').toHaveText('EC2');
      await expect(header, 'the header leads to the route').toHaveAttribute('href', EC2.route);
      await expect
        .poll(async () => currentOf(await navigationTree(page)), { message: 'the one current link', ...ACTION })
        .toEqual(['header EC2']);
    },
  );

  await lines.line(
    'On `/aws/ec2` choose "Elastic Load Balancing" (a sub-service without a screen) → its page, the `h1` "Elastic Load Balancing", offers "Go to EC2"; choose it → the address is `/aws/ec2`, the `h1` is "Amazon Elastic Compute Cloud", and the document was not reloaded',
    async () => {
      await page.goto(EC2.route);
      await expectLanding(page, EC2.route, EC2_LABEL);
      await markPage(page);
      await landingPart(page, ELB.href).click(ACTION);
      await expect(page).toHaveURL(addressOf(ELB.href));
      await expect(heading(page, ELB.text), `the h1 "${ELB.text}"`).toBeVisible();
      const goToEc2 = page.getByRole('main').getByRole('link', { name: 'Go to EC2', exact: true });
      await expect(goToEc2, '"Go to EC2"').toBeVisible();
      await goToEc2.click(ACTION);
      await expectLanding(page, EC2.route, EC2_LABEL);
      expect(await stillSamePage(page), 'no document was loaded').toBe(true);
    },
  );

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.aws-landing-every-declared-service-has-its-parts', async ({ ctx, page }) => {
  await startStack(ctx);
  const lines = new Lines(ctx);

  /** Opens the landing page of `service` and reads its parts and its navigation with every section open. */
  async function read(service: string, labels: Record<string, string>) {
    const { route, introduction: text } = LANDING_SERVICES[service];
    const label = labels[route];
    if (label === undefined) throw new Error(`Home lists no service at ${route}`);
    await page.goto(route);
    await expectLanding(page, route, label);
    await expect(introduction(page, text), `the introduction of ${service}`).toBeVisible();
    await openEverySection(page);
    return { parts: await landingParts(page), tree: await navigationTree(page) };
  }

  /** The labels Home lists, by route. */
  async function homeLabels(): Promise<Record<string, string>> {
    await page.goto('/');
    await expectHome(page);
    return labelsByRoute(page);
  }

  await lines.line(
    'For each of the 18, open its route → the `h1` is the service\'s label as Home lists it and the service\'s introduction of R6 is shown; every link of the side navigation of the same page below its header (each entry, each sub-service) is on the page under "Resource kinds" with the same name and address, none twice, and the page has no part the navigation lacks; a part is told apart by "No screen yet" exactly when its link in the navigation is described so',
    async () => {
      const labels = await homeLabels();
      const problems: string[] = [];
      for (const service of Object.keys(LANDING_SERVICES)) {
        const { parts, tree } = await read(service, labels);
        const found: string[] = [];
        const onPage = parts.map(pair);
        const inNavigation = tree.links.map(pair);
        if (inNavigation.length === 0) found.push('the navigation has no link');
        const missing = inNavigation.filter((link) => !onPage.includes(link));
        const extra = onPage.filter((link) => !inNavigation.includes(link));
        if (missing.length > 0) found.push(`not on the page: ${missing.join('; ')}`);
        if (extra.length > 0) found.push(`not in the navigation: ${extra.join('; ')}`);
        if (twice(onPage).length > 0) found.push(`twice: ${twice(onPage).join('; ')}`);
        const apart = (links: { text: string; href: string; description: string }[]) =>
          links
            .filter((link) => link.description !== '')
            .map((link) => `${pair(link)} (${link.description})`)
            .sort();
        const wrong = [...apart(parts), ...apart(tree.links)].filter((entry) => !entry.endsWith(`(${NO_SCREEN_YET})`));
        if (wrong.length > 0) found.push(`described by other words: ${wrong.join('; ')}`);
        if (JSON.stringify(apart(parts)) !== JSON.stringify(apart(tree.links))) {
          found.push(
            `told apart on the page: ${apart(parts).join('; ')} | in the navigation: ${apart(tree.links).join('; ')}`,
          );
        }
        ctx.log(`${service}: ${String(parts.length)} parts, ${String(apart(parts).length)} without a screen`);
        if (found.length > 0) problems.push(`${service}: ${found.join(' | ')}`);
      }
      expect(problems, 'the landing page of each service against its navigation').toEqual([]);
    },
  );

  await lines.line(
    "For each of them that the inventory (`support/aws-entries.json`) holds → the page's parts are the inventory's links for the service, by name and address",
    async () => {
      const labels = await homeLabels();
      const problems: string[] = [];
      const held = Object.keys(LANDING_SERVICES).filter((service) => INVENTORY[service] !== undefined);
      expect(held, 'the inventory holds services with a landing page').not.toEqual([]);
      for (const service of held) {
        const { parts } = await read(service, labels);
        const onPage = parts.map(pair).sort();
        const wanted = inventoryLinks(service).map(pair).sort();
        if (JSON.stringify(onPage) !== JSON.stringify(wanted)) {
          const missing = wanted.filter((link) => !onPage.includes(link));
          const extra = onPage.filter((link) => !wanted.includes(link));
          problems.push(`${service}: missing ${missing.join('; ')} | not of the inventory ${extra.join('; ')}`);
        }
      }
      expect(problems, "the parts of each service against the inventory's links").toEqual([]);
    },
  );

  await lines.line(
    'Open `/aws/kinesis` (a service without screens) → its "no screen yet" page as before: the `h1` "Amazon Kinesis", "Studio has no screen for Amazon Kinesis yet.", no "Resource kinds"',
    async () => {
      expect(NO_SCREEN_SERVICE, 'the service without screens the line names').toEqual(
        expect.objectContaining({ label: 'Amazon Kinesis', path: '/aws/kinesis' }),
      );
      await page.goto(NO_SCREEN_SERVICE.path);
      await expectNoScreenYet(page, NO_SCREEN_SERVICE.label, NO_SCREEN_SERVICE.path);
      await expect(
        page.getByRole('heading', { name: RESOURCE_KINDS, exact: true }),
        `no "${RESOURCE_KINDS}"`,
      ).toHaveCount(0);
    },
  );

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.aws-landing-calls-nothing', async ({ ctx, page, context }) => {
  const stack = await startStack(ctx);
  const lines = new Lines(ctx);
  const engineOrigin = new URL(stack.engine.url).origin;
  const traffic = Traffic.attach(ctx, context, page);
  const listBuckets = () =>
    traffic.requests.filter((request) => isListBuckets(request.url, request.method, engineOrigin)).length;

  await lines.line(
    'Open `/aws/s3` and wait for the emulator line to read "Connected at `<endpoint>`" → every request the page sent went to Studio\'s own origin or the engine, and none of those to the engine is an AWS operation (the connection status alone)',
    async () => {
      await page.goto(S3.route);
      await expectLanding(page, S3.route, 'Amazon Simple Storage Service');
      await expectLine(page, connectedAt(stack.emulatorPort));
      const studioOrigin = new URL(page.url()).origin;
      const sent = traffic.requests.map((request) => ({ method: request.method, url: new URL(request.url) }));
      ctx.log(`requests: ${JSON.stringify(sent.map((request) => `${request.method} ${request.url.href}`))}`);
      expect(sent.length, 'the page sent requests').toBeGreaterThan(0);
      expect(
        sent
          .filter((request) => request.url.origin !== studioOrigin && request.url.origin !== engineOrigin)
          .map((request) => request.url.href),
        "requests to another origin than Studio's and the engine's",
      ).toEqual([]);
      const toEngine = sent.filter((request) => request.url.origin === engineOrigin);
      expect(toEngine.length, 'the connection status was asked of the engine').toBeGreaterThan(0);
      expect(
        toEngine
          .filter((request) => !request.url.pathname.startsWith('/__emuforge/'))
          .map((request) => `${request.method} ${request.url.pathname}${request.url.search}`),
        "requests to the engine's AWS endpoint",
      ).toEqual([]);
    },
  );

  await lines.line(
    'On it, choose "General purpose buckets" → the address is `/aws/s3/buckets`, and only now a `ListBuckets` is sent',
    async () => {
      await page.goto(S3.route);
      await expectLanding(page, S3.route, 'Amazon Simple Storage Service');
      await expectLine(page, connectedAt(stack.emulatorPort));
      expect(listBuckets(), 'no `ListBuckets` before the part is chosen').toBe(0);
      const part = landingPart(page, S3.list);
      await expect(part, 'the part at /aws/s3/buckets').toHaveText('General purpose buckets');
      await part.click(ACTION);
      await expect(page).toHaveURL(addressOf(S3.list));
      await expect.poll(listBuckets, { message: 'a `ListBuckets` is sent', ...ACTION }).toBeGreaterThan(0);
    },
  );

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.aws-navigation-marks-entries-without-a-screen', async ({ ctx, page }) => {
  await startStack(ctx);
  const lines = new Lines(ctx);

  /** Opens the queue list and waits for its navigation: "Queues" is its one current link. */
  async function openQueues(): Promise<void> {
    await page.goto(QUEUES.href);
    await expect(heading(page, 'Queues'), 'the h1 "Queues"').toBeVisible();
    await expect
      .poll(async () => currentOf(await navigationTree(page)), { message: 'the one current link', ...ACTION })
      .toEqual(['Queues']);
  }

  await lines.line(
    'Open `/aws/sqs/queues` → in the side navigation the link "Message move tasks" has no text "No screen yet" beside it (its list item\'s visible text is its label alone), it carries a mark (an image-role or `svg` element inside its list item), and its accessible description is "No screen yet"; the link "Queues" has no mark and no description',
    async () => {
      await openQueues();
      // The pointer rests on the page's `h1`, off the navigation: the words are drawn only on hover and focus.
      await movePointerTo(page, heading(page, 'Queues'));
      await expect(navigationLink(page, MOVE_TASKS.href), '"Message move tasks"').toHaveAccessibleDescription(
        NO_SCREEN_YET,
      );
      await expect(navigationLink(page, QUEUES.href), '"Queues"').toHaveAccessibleDescription('');
      const tree = await navigationTree(page);
      ctx.log(`side navigation: ${JSON.stringify(tree.links)}`);
      expect(
        tree.links.map((link) => ({
          text: link.text,
          beside: link.beside,
          mark: link.mark,
          description: link.description,
        })),
        'the links: the words drawn beside each, its mark and its description',
      ).toEqual([
        { text: QUEUES.text, beside: '', mark: false, description: '' },
        { text: MOVE_TASKS.text, beside: '', mark: true, description: NO_SCREEN_YET },
      ]);
    },
  );

  await lines.line(
    'Move the pointer over "Message move tasks" → the words "No screen yet" are visible; move the pointer onto the words → still visible; move it away to the page\'s `h1` → not visible',
    async () => {
      await openQueues();
      const link = navigationLink(page, MOVE_TASKS.href);
      const words = await describedBy(page, link);
      await movePointerTo(page, heading(page, 'Queues'));
      await expect(words, 'the words at rest').toBeHidden();
      await movePointerTo(page, link);
      await expect(words, 'the words with the pointer over the entry').toBeVisible();
      await expect(words, 'the words').toHaveText(NO_SCREEN_YET);
      await movePointerTo(page, words);
      await expect(words, 'the words with the pointer on them').toBeVisible();
      await movePointerTo(page, heading(page, 'Queues'));
      await expect(words, 'the words with the pointer on the h1').toBeHidden();
    },
  );

  await lines.line(
    'Focus "Message move tasks" with the keyboard (Tab from the link before it) → the words are visible; press Esc → not visible, and focus is still on the link; press Enter → the address is `/aws/sqs/message-move-tasks` and the page says "Studio has no screen that lists these across SQS yet."',
    async () => {
      await openQueues();
      await movePointerTo(page, heading(page, 'Queues'));
      const link = navigationLink(page, MOVE_TASKS.href);
      const words = await describedBy(page, link);
      await navigationLink(page, QUEUES.href).focus(ACTION);
      await page.keyboard.press('Tab');
      await expect(link, 'focus is on "Message move tasks"').toBeFocused();
      await expect(words, 'the words with focus on the entry').toBeVisible();
      await page.keyboard.press('Escape');
      await expect(words, 'the words after Esc').toBeHidden();
      await expect(link, 'focus is still on the link').toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(addressOf(MOVE_TASKS.href));
      await expect(statement(page, acrossStatement('SQS')), 'the statement of the entry page').toBeVisible();
    },
  );

  await lines.line(
    'Open `/aws/ec2/instances` and open the section of a range of entries without a screen → every link in it has the description "No screen yet" and a mark, and no visible text "No screen yet" is in the navigation',
    async () => {
      await page.goto(EC2.list);
      await expect(heading(page, 'Instances'), 'the h1 "Instances"').toBeVisible();
      await expect
        .poll(async () => currentOf(await navigationTree(page)), { message: 'the one current link', ...ACTION })
        .toEqual(['Instances']);
      await movePointerTo(page, heading(page, 'Instances'));
      await openEverySection(page);
      await movePointerTo(page, heading(page, 'Instances'));
      const tree = await navigationTree(page);
      // A range is a section inside a group: its links have a section around them that is no group of the service.
      const inRanges = tree.links.filter((link) => link.sections.some((title) => !EC2_GROUPS.includes(title)));
      ctx.log(
        `ranges: ${JSON.stringify([...new Set(inRanges.map((link) => link.sections.join(' > ')))])}, ${String(inRanges.length)} links`,
      );
      expect(inRanges.length, 'the navigation has ranges of entries without a screen').toBeGreaterThan(0);
      expect(
        inRanges.filter((link) => link.description !== NO_SCREEN_YET || !link.mark).map(pair),
        'links of a range without the description or without a mark',
      ).toEqual([]);
      expect(
        tree.links.filter((link) => link.beside !== '').map((link) => `${pair(link)}: ${link.beside}`),
        'links with words drawn beside them',
      ).toEqual([]);
      await expect(
        page.locator(createWrapper().findSideNavigation().toSelector()).getByText(NO_SCREEN_YET).filter({ visible: true }),
        'no visible text "No screen yet" in the navigation',
      ).toHaveCount(0);
    },
  );

  lines.end();
});
