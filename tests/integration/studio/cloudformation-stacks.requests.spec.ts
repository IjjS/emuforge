// Request check of CloudFormation's stacks (issue 741, test-criteria/cloudformation.md, "Request scenarios of
// CloudFormation"): `listStacks` of `api.ts`, with the two shapes `useStackListing` gives it (no token, then the
// token of the page before). A deleted stack stays in the answer of `ListStacks`, so the stacks the check made stay
// in the run's emulator as deleted ones after its cleanup; the check asserts of the stacks it made and of the direct
// answer, never of a number of stacks.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import { directStacks, NOTHING_ELSE, waitUntilAll, waitUntilCreated } from './services/cloudformation/stacks';

interface StackRow {
  id: string;
  name: string;
  status: string;
  created: Date;
  description: string | undefined;
}

interface Api {
  listStacks(endpoint: string, token: string | undefined, signal: AbortSignal): Promise<{ items: StackRow[]; next?: string }>;
}

/** The most stacks the check makes before it gives up on a second page. */
const MOST_STACKS = 300;

/** The most pages `listStacks` is followed before the check gives up. */
const MOST_PAGES = 1000;

test('studio.cloudformation-request-list-stacks-pages', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const direct = directStacks(ctx, ctx.emulatorPort);
  const api = await studio.load<Api>('providers/aws/area/services/cloudformation/api.ts');
  const prefix = checkPrefix(ctx, 'cfn-rq-pages');
  const made: string[] = [];
  ctx.own({
    dispose: async () => {
      for (const id of made) await direct.remove(id);
    },
  });
  const make = async () => {
    const id = await direct.create(`${prefix}-${String(made.length).padStart(3, '0')}`, NOTHING_ELSE);
    made.push(id);
    return id;
  };

  const first = await make();
  await waitUntilCreated(direct, first);
  const settled = (await direct.listAll()).find((stack) => stack.StackId === first)?.StackStatus;
  if (!settled) throw new EnvError('a direct ListStacks does not report the stack the check made');
  while (!(await direct.list()).next) {
    if (made.length >= MOST_STACKS)
      throw new EnvError(`a direct ListStacks gives no token after ${String(MOST_STACKS)} stacks made`);
    await make();
  }
  await waitUntilAll(direct, made, settled);

  const directFirst = await direct.list();
  const page = await api.listStacks(studio.endpoint, undefined, studio.signal);
  expect(
    page.items.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      created: row.created.getTime(),
      description: row.description,
    })),
    'the first page: in order, what the emulator reports for its first page',
  ).toEqual(
    directFirst.rows.map((stack) => ({
      id: stack.StackId,
      name: stack.StackName,
      status: stack.StackStatus,
      created: stack.CreationTime?.getTime(),
      description: stack.TemplateDescription,
    })),
  );
  expect(page.items.length, 'the first page holds stacks').toBeGreaterThan(0);
  expect(page.next, 'the first page gives a token').toBeTruthy();

  const firstIds = new Set(page.items.map((row) => row.id));
  const listed = [...page.items];
  let token = page.next;
  for (let pages = 0; token !== undefined; pages++) {
    if (pages >= MOST_PAGES) throw new EnvError(`listStacks did not end in ${String(MOST_PAGES)} pages`);
    const next = await api.listStacks(studio.endpoint, token, studio.signal);
    expect(
      next.items.filter((row) => firstIds.has(row.id)),
      "a later page holds none of the first page's ids",
    ).toEqual([]);
    listed.push(...next.items);
    token = next.next;
  }
  expect(listed.length, 'a page after the first holds a stack').toBeGreaterThan(page.items.length);
  for (const id of made)
    expect(listed.filter((row) => row.id === id).length, `the stack ${id} is given once`).toBe(1);
});
