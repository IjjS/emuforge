import { expect } from '../../support/check';
import { type Check, pages, refusal } from './check';
import { absent } from './direct';
import { Tags, complete } from './settings';

export async function tags(w: Check, id: string) {
  const { name, a, e, s } = w,
    r = await w.api('groups/requests');
  const removed = id.endsWith('-removed');
  await w.group(name, removed ? { Tags } : await complete(w, true));
  const arn = await r.workGroupArn(e, name, s);
  expect(arn).toBe(await w.arn());
  const tags = [
      { key: 'team', value: 'green' },
      { key: 'new', value: name },
    ],
    keys = ['team'];
  const write = () => r.tagResource(e, { arn, tags }, s),
    drop = () => r.untagResource(e, { arn, keys }, s),
    read = (token?: string) => r.listTagsForResource(e, arn, token, s);
  const ResourceARN = await w.arn();
  if (removed) {
    const other = await w.group(name + 'other', { Tags }),
      control = await w.tags(other);
    expect(await w.tags()).toEqual(control);
    await a.deleteWorkGroup({ WorkGroup: name });
    if (id === 'tags-removed') await refusal(a.listTagsForResource({ ResourceARN }), () => read());
    if (id === 'tag-removed')
      await refusal(a.tagResource({ ResourceARN, Tags: tags.map((x) => ({ Key: x.key, Value: x.value })) }), write);
    if (id === 'untag-removed') await refusal(a.untagResource({ ResourceARN, TagKeys: keys }), drop);
    await absent(w.detail());
    expect(await w.tags(other)).toEqual(control);
    return;
  }
  if (id === 'tags') {
    const all = await pages(read, async (NextToken) => {
      const p = await a.listTagsForResource({ ResourceARN, NextToken });
      return { items: p.Tags?.map((x) => ({ key: x.Key, value: x.Value })), next: p.NextToken };
    });
    expect(all.length).toBe(Tags.length);
    return;
  }
  const before = await w.detail();
  if (id === 'tag') await write();
  else await drop();
  const expected = [Tags[1]!, ...(id === 'tag' ? tags.map((x) => ({ Key: x.key, Value: x.value })) : [])];
  const actual = await w.tags();
  expect(actual).toHaveLength(expected.length);
  expect(actual).toEqual(expect.arrayContaining(expected));
  expect(await w.detail()).toEqual(before);
}
export async function deletion(w: Check, id: string) {
  const { a, name, e, s } = w,
    r = await w.api('groups/requests');
  await w.bucket();
  await w.group(name, { Configuration: w.output });
  const recursive = id === 'delete-recursive',
    input = { WorkGroup: name };
  const drop = () => r.deleteWorkGroup(e, { name, recursive }, s);
  const query = id === 'delete-group' ? undefined : await w.seed('SELECT 1');
  if (id === 'delete-refused') {
    const before = await w.detail();
    expect(r.isWorkGroupNotEmpty(await refusal(a.deleteWorkGroup(input), drop))).toBe(true);
    expect(await w.detail()).toEqual(before);
    expect(await w.history()).toEqual([query]);
    return;
  }
  const statement = { ...input, StatementName: name };
  let saved;
  if (recursive) {
    await a.createPreparedStatement({ ...statement, QueryStatement: 'SELECT 2' });
    const { NamedQueryId } = await a.createNamedQuery({
      ...input,
      Name: name,
      QueryString: 'SELECT 3',
      Database: await w.database(),
    });
    saved = (await a.getNamedQuery({ NamedQueryId })).NamedQuery!;
  }
  await drop();
  w.wire('DeleteWorkGroup', { ...input, ...(recursive && { RecursiveDeleteOption: true }) });
  await absent(w.detail());
  expect((await a.listWorkGroups({})).WorkGroups!.map((x) => x.Name)).not.toContain(name);
  if (recursive) {
    await absent(a.getQueryExecution({ QueryExecutionId: query! }));
    await absent(a.getPreparedStatement(statement));
    expect((await a.getNamedQuery({ NamedQueryId: saved!.NamedQueryId })).NamedQuery).toEqual(saved);
  }
}
