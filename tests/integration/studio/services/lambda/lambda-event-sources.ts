import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';
import { expect, startStack, type Ctx } from '../../support';
import { directIam, directSqs, type DirectAnswer } from '../../support/aws-clients-general';
import { formField, openSelect } from '../../support/form-choices';
import { checkPrefix } from '../../support/service-screens';
import { lambdaDirect, LambdaSeeded } from './lambda';
import { functionPath } from './lambda-list';
import { submitDialog } from './lambda-releases';

interface Mapping {
  UUID: string;
  FunctionArn: string;
  EventSourceArn: string;
  State: string;
  StartingPosition?: string;
  LastProcessingResult?: string;
}

function body(response: DirectAnswer, operation: string) {
  if ('error' in response) throw Error(operation + ': ' + response.error);
  if (response.status < 200 || response.status >= 300) throw Error(operation + ': ' + response.body);
  return response.body;
}

const readActions = ['sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:GetQueueAttributes'];

/** A queue, a role that may read it unless `grant` is false, and a function with that role, all made directly. */
export async function eventFixture(ctx: Ctx, tag: string, grant = true) {
  const { emulatorPort: port } = await startStack(ctx);
  const prefix = checkPrefix(ctx, tag);
  const seed = new LambdaSeeded(ctx, port, prefix);
  const sourceName = prefix + '-source';
  const sqs = async (action: string, input: object) =>
    JSON.parse(body(await directSqs(ctx, port, action, input), action) || '{}');
  const queueUrl: string = (await sqs('CreateQueue', { QueueName: sourceName })).QueueUrl;
  ctx.own({ async dispose() { await sqs('DeleteQueue', { QueueUrl: queueUrl }); } });
  const arn: string = (await sqs('GetQueueAttributes', { QueueUrl: queueUrl, AttributeNames: ['QueueArn'] })).Attributes.QueueArn;
  expect(arn).toBeTruthy();
  const roleName = prefix + '-role';
  const role = await seed.role(roleName);
  if (grant) {
    const policy = { RoleName: roleName, PolicyName: 'source' };
    const document = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: readActions, Resource: '*' }] };
    body(await directIam(ctx, port, 'PutRolePolicy', { ...policy, PolicyDocument: JSON.stringify(document) }), 'PutRolePolicy');
    ctx.own({ async dispose() { body(await directIam(ctx, port, 'DeleteRolePolicy', policy), 'DeleteRolePolicy'); } });
  }

  async function mappings(name: string): Promise<Mapping[]> {
    // A fixture owns at most one mapping for each of its uniquely named functions.
    const answer = await lambdaDirect(ctx, port, 'GET', ['2015-03-31', 'event-source-mappings', ''], { FunctionName: name });
    return JSON.parse(body(answer, 'ListEventSourceMappings')).EventSourceMappings;
  }
  async function makeFunction(suffix: string) {
    const name = prefix + '-' + suffix;
    const fn = await seed.function(name, { role, runtime: 'python3.12' });
    ctx.own({ async dispose() {
      // A refusal of one is a mapping already going: the list coming to be empty is the condition.
      for (const row of await mappings(name)) {
        await lambdaDirect(ctx, port, 'DELETE', ['2015-03-31', 'event-source-mappings', row.UUID]);
      }
      await expect.poll(() => mappings(name), { timeout: 20_000 }).toEqual([]);
    } });
    return { name, arn: fn.FunctionArn };
  }
  return {
    arn, port, fn: await makeFunction('function'), makeFunction, mappings,
    /**
     * A mapping of the source for the function `name`, made directly and settled: the direct read no longer gives
     * the `State` the create's answer gave (issue 730, R5: the fixture holds no word of a state).
     */
    async connect(name: string): Promise<string> {
      const row = await lambdaDirect(ctx, port, 'POST', ['2015-03-31', 'event-source-mappings', ''], {}, {
        FunctionName: name, EventSourceArn: arn,
      });
      const made: Mapping = JSON.parse(body(row, 'CreateEventSourceMapping'));
      await expect
        .poll(async () => (await mappings(name)).find((mapping) => mapping.UUID === made.UUID)?.State, { timeout: 30_000 })
        .not.toBe(made.State);
      return made.UUID;
    },
    /** The code and message the emulator gives a direct `CreateEventSourceMapping` of the source that it refuses. */
    async refusal(name: string): Promise<{ code: string; message: string }> {
      const answer = await lambdaDirect(ctx, port, 'POST', ['2015-03-31', 'event-source-mappings', ''], {}, {
        FunctionName: name, EventSourceArn: arn,
      });
      if ('error' in answer) throw Error('CreateEventSourceMapping: ' + answer.error);
      expect(answer.status, answer.body).toBeGreaterThanOrEqual(400);
      expect(answer.errorType, answer.body).toBeTruthy();
      expect(answer.message, answer.body).toBeTruthy();
      return { code: answer.errorType ?? '', message: answer.message ?? '' };
    },
    queueArn: async () => (await sqs('GetQueueAttributes', { QueueUrl: queueUrl, AttributeNames: ['QueueArn'] })).Attributes.QueueArn,
  };
}

const table = createWrapper('[role="tabpanel"]').findTable();
const modal = createWrapper().findModal();
export const action = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Event source mapping actions' }).getByRole('button', { name, exact: true });

export async function openSources(page: Page, name: string) {
  await page.goto(functionPath(name) + '?tab=event-sources');
  await expect(action(page, 'Refresh')).toBeEnabled();
}

/** Adds the queue `arn` as an event source: the source type "SQS queue" by its value, then the queue by its value, the ARN. */
export async function addSource(page: Page, arn: string) {
  await action(page, 'Add event source').click();
  const scope = page.locator(modal.toSelector());
  const type = await openSelect(formField(scope, 'Source type'));
  await type.choose('sqs');
  const queue = await openSelect(formField(scope, 'Queue'));
  await queue.loadUntil(arn);
  await queue.choose(arn);
  await submitDialog(page, 'Add event source');
  await expect(page.locator(modal.toSelector())).toBeHidden();
}

/**
 * Presses "Refresh" until the tab has settled on what is asked (bounded): `absent`, no mapping of `arn`; or the
 * action `offered` can be chosen for it, its button enabled and not only labelled, which is Studio's own reading of
 * the mapping's `State`. Returns the mapping as the relayed answer gave it, whose `State` the row shows; the caller
 * compares it with the direct read. No word of a state is written here (issue 730, R5).
 */
export async function settledList(
  page: Page,
  name: string,
  arn: string,
  offered: 'Disable' | 'Enable' | 'absent',
): Promise<Mapping | undefined> {
  let settled: Mapping | undefined;
  await expect(async () => {
    const refresh = action(page, 'Refresh');
    const loading = page.locator(table.findLoadingText().toSelector());
    await expect(loading).toBeHidden();
    await expect(refresh).toBeEnabled();
    const [request] = await Promise.all([
      page.waitForRequest(request => {
        const url = new URL(request.url());
        return request.method() === 'GET' && url.pathname.replace(/\/$/, '').endsWith('/event-source-mappings') &&
          url.searchParams.get('FunctionName') === name;
      }, { timeout: 4000 }),
      refresh.click({ timeout: 4000 }),
    ]);
    const response = await request.response();
    if (!response?.ok()) throw Error('Mapping Refresh did not return the list');
    expect(await response.finished()).toBeNull();
    const list: { EventSourceMappings: Mapping[] } = await response.json();
    const observed = list.EventSourceMappings.find(row => row.EventSourceArn === arn);
    await expect(refresh).toBeEnabled();
    await expect(loading).toBeHidden();
    if (offered === 'absent') {
      expect(observed).toBeUndefined();
      await expect(page.locator(table.findEmptySlot().toSelector())).toHaveText('No event sources', { timeout: 1000 });
    } else {
      expect(observed).toBeDefined();
      const cell = (column: number) => page.locator(table.findBodyCell(1, column).toSelector());
      await expect(cell(2)).toContainText(arn, { timeout: 1000 });
      // The table selects one row at a time: choosing the chosen row again leaves it chosen.
      await chooseMapping(page);
      await expect(action(page, offered)).toBeEnabled({ timeout: 1000 });
      await expect(cell(3)).toHaveText(observed?.State ?? '', { timeout: 1000 });
    }
    settled = observed;
  }).toPass({ timeout: 30_000 });
  return settled;
}

export async function chooseMapping(page: Page) {
  await page.locator(table.findRowSelectionArea(1).toSelector()).click();
}

export const errorFlash = (page: Page) => page.locator(createWrapper().findFlashbar().findItemsByType('error').toSelector());
