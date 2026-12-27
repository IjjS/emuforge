import { expect, test, type StudioCode } from './support/request-check';
import type { Ctx } from './support/check';
import { items, refusalOf, textAt } from './services/ec2/ec2';
import { asked, seeded } from './services/ec2/ec2-requests';
import { base, groupFilter, required, tags } from './services/ec2/rule-edits';

type Action =
  'read' | 'add' | 'add-empty' | 'edit' | 'clear' | 'reserved' | 'delete' | 'absent' | 'stale-save' | 'stale-delete';

async function checkTags(ctx: Ctx, studio: StudioCode, kind: 'group' | 'pair', action: Action) {
  const { seed, port, prefix } = await seeded(ctx, `tags-${kind}-${action}_`);
  const name = `${prefix}-resource`;
  const pair = kind === 'pair';
  const stale = action.startsWith('stale-');
  const pairs = async () => items((await asked(ctx, port, 'DescribeKeyPairs')).root, 'keySet');
  async function make() {
    if (!pair) return seed.group(name, 'Tag target');
    await seed.keyPair(name);
    return required(
      (await pairs()).find((p) => textAt(p, 'keyName') === name),
      'keyPairId',
    );
  }
  const old = await make();
  if (stale) await asked(ctx, port, 'DeleteKeyPair', { KeyName: name });
  const id = stale ? await make() : old;
  if (stale) expect(id).not.toBe(old);
  await asked(ctx, port, 'CreateTags', {
    'ResourceId.1': id,
    'Tag.1.Key': 'empty',
    'Tag.1.Value': '',
    'Tag.2.Key': 'keep spaces',
    'Tag.2.Value': 'two  spaces',
    'Tag.3.Key': 'target',
    'Tag.3.Value': 'original',
  });
  const expected = new Map([
    ['empty', ''],
    ['keep spaces', 'two  spaces'],
    ['target', 'original'],
  ]);
  const read = async () => {
    const nodes = pair
      ? await pairs()
      : items((await asked(ctx, port, 'DescribeSecurityGroups', groupFilter(id))).root, 'securityGroupInfo');
    const idField = pair ? 'keyPairId' : 'groupId';
    if (stale) expect(nodes.some((n) => textAt(n, idField) === old)).toBe(false);
    const node = nodes.find((n) => textAt(n, idField) === id);
    expect(required(node, pair ? 'keyName' : 'groupName')).toBe(name);
    const result = tags(node!);
    expect(result).toEqual(
      [...expected].map(([key, value]) => ({ key, value })).sort((a, b) => a.key.localeCompare(b.key)),
    );
    return result;
  };
  await read();

  const { endpoint, signal } = studio;
  type Tag = { key: string; value: string };
  type Tagged = { name: string; id?: string; tags?: Tag[] };
  if (action !== 'read') {
    const api = await studio.load<{
      putResourceTag(e: string, id: string, tag: Tag, s: AbortSignal): Promise<void>;
      deleteResourceTag(e: string, id: string, key: string, s: AbortSignal): Promise<void>;
    }>(base + 'resource-tag-api.ts');
    if (action === 'absent' || action === 'delete' || action === 'stale-delete') {
      const key = action === 'absent' ? 'missing' : 'target';
      await api.deleteResourceTag(endpoint, old, key, signal);
      if (!stale) expected.delete(key);
    } else {
      const key = action.startsWith('add') ? 'new' : action === 'reserved' ? 'aws:x' : 'target';
      const value = action === 'clear' || action === 'add-empty' ? '' : 'changed';
      const save = () => api.putResourceTag(endpoint, old, { key, value }, signal);
      if (stale || action === 'reserved') {
        const reason = await refusalOf(ctx, port, 'CreateTags', {
          'ResourceId.1': old,
          'Tag.1.Key': key,
          'Tag.1.Value': value,
        });
        await expect(save()).rejects.toMatchObject({ failure: { kind: 'other', ...reason } });
      } else {
        await save();
        expected.set(key, value);
      }
    }
  }
  const direct = await read();
  let resource: Tagged | undefined;
  if (pair) {
    const api = await studio.load<{ listKeyPairs(e: string, s: AbortSignal): Promise<Tagged[]> }>(
      base + 'key-pair-api.ts',
    );
    const list = await api.listKeyPairs(endpoint, signal);
    if (stale) expect(list.some((p) => p.id === old)).toBe(false);
    resource = list.find((p) => p.name === name);
  } else {
    const api = await studio.load<{
      getSecurityGroup(e: string, id: string, s: AbortSignal): Promise<{ found: boolean; group?: Tagged }>;
    }>(base + 'group-api.ts');
    const result = await api.getSecurityGroup(endpoint, id, signal);
    expect(result.found).toBe(true);
    resource = result.group;
  }
  expect(resource).toMatchObject({ id, name });
  expect(resource?.tags?.slice().sort((a, b) => a.key.localeCompare(b.key))).toEqual(direct);
}

test('studio.ec2-request-group-tags-read', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'read'));
test('studio.ec2-request-group-tag-add', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'add'));
test('studio.ec2-request-group-tag-add-empty', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'add-empty'));
test('studio.ec2-request-group-tag-edit', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'edit'));
test('studio.ec2-request-group-tag-clear', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'clear'));
test('studio.ec2-request-group-tag-reserved', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'reserved'));
test('studio.ec2-request-group-tag-delete', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'delete'));
test('studio.ec2-request-group-tag-absent', async ({ ctx, studio }) => checkTags(ctx, studio, 'group', 'absent'));
test('studio.ec2-request-pair-tags-read', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'read'));
test('studio.ec2-request-pair-tag-add', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'add'));
test('studio.ec2-request-pair-tag-add-empty', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'add-empty'));
test('studio.ec2-request-pair-tag-edit', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'edit'));
test('studio.ec2-request-pair-tag-clear', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'clear'));
test('studio.ec2-request-pair-tag-reserved', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'reserved'));
test('studio.ec2-request-pair-tag-delete', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'delete'));
test('studio.ec2-request-pair-tag-absent', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'absent'));
test('studio.ec2-request-pair-tag-stale-save', async ({ ctx, studio }) => checkTags(ctx, studio, 'pair', 'stale-save'));
test('studio.ec2-request-pair-tag-stale-delete', async ({ ctx, studio }) =>
  checkTags(ctx, studio, 'pair', 'stale-delete'));
