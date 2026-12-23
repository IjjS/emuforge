// The description handed to Details by CreateTable, compared with a later direct read (issue 513).
import { expect, test, type StudioCode } from './support/request-check';
import type { Ctx } from './support/check';
import { checkPrefix } from './support/service-screens';
import { DynamoDbSeeded, tableDirect } from './services/dynamodb/dynamodb';

type Key = { name: string; type: string };
type Capacity = { mode: 'on-demand' } | { mode: 'provisioned'; read: number; write: number };
type Input = { name: string; partitionKey: Key; sortKey?: Key; capacity: Capacity };
const source = 'providers/aws/area/services/dynamodb/';

async function checkCreation(ctx: Ctx, studio: StudioCode, capacity: Capacity) {
  const prefix = checkPrefix(ctx, `ddb-${capacity.mode}`);
  const name = `${prefix}-t`;
  const port = ctx.emulatorPort;
  new DynamoDbSeeded(ctx, port, prefix);
  const { createTable } = await studio.load<{
    createTable(endpoint: string, input: Input, signal: AbortSignal): Promise<(Input & { status?: string }) | undefined>;
  }>(source + 'api.ts');
  const { statusText } = await studio.load<{
    statusText(status?: string): { text: string; type: string };
  }>(source + 'format.ts');
  const input: Input = { name, partitionKey: { name: 'pk', type: 'S' }, capacity };
  if (capacity.mode === 'on-demand') input.sortKey = { name: 'sk', type: 'N' };

  expect(await tableDirect(ctx, port, name)).toBeNull();
  const created = await createTable(studio.endpoint, input, studio.signal);
  const held = await tableDirect(ctx, port, name);
  if (!created || !held) throw new Error('Expected a creation description and a directly readable table');
  expect(held.TableName).toBe(name);
  expect(created.name).toBe(held.TableName);
  const keys = held.KeySchema.map(({ AttributeName, KeyType }) => ({
    role: KeyType,
    name: AttributeName,
    type: held.AttributeDefinitions.find((attr) => attr.AttributeName === AttributeName)?.AttributeType,
  }));
  expect(keys).toEqual([
    { role: 'HASH', ...input.partitionKey },
    ...(input.sortKey ? [{ role: 'RANGE', ...input.sortKey }] : []),
  ]);
  expect(created.partitionKey).toEqual(input.partitionKey);
  expect(created.sortKey).toEqual(input.sortKey);
  const mode = held.BillingModeSummary?.BillingMode ?? 'PROVISIONED';
  expect(mode).toBe(capacity.mode === 'on-demand' ? 'PAY_PER_REQUEST' : 'PROVISIONED');
  expect(created.capacity.mode).toBe(capacity.mode);
  if (capacity.mode === 'provisioned') {
    expect(held.ProvisionedThroughput).toMatchObject({ ReadCapacityUnits: 5, WriteCapacityUnits: 7 });
  }
  // DescribeTable can already report Active by the time the first read returns.
  const label = statusText(created.status);
  expect(['Creating', 'Active', 'Updating', 'Deleting']).toContain(label.text);
  expect(label.type).not.toBe('info');
  expect(label.text).not.toBe(created.status);
}

test('studio.dynamodb-request-create-on-demand', async ({ ctx, studio }) => {
  await checkCreation(ctx, studio, { mode: 'on-demand' });
});

test('studio.dynamodb-request-create-provisioned', async ({ ctx, studio }) => {
  await checkCreation(ctx, studio, { mode: 'provisioned', read: 5, write: 7 });
});
