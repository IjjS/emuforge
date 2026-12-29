import { expect } from '../../support/check';
import { type Check, batch, listing, pages, refusal, summary } from './check';
import { absent } from './direct';

export async function named(w: Check, id: string) {
  const { a, name, e, s } = w,
    q = await w.api('named/requests');
  const database = await w.database(),
    workGroup = await w.group(),
    empty = await w.group(name + 'other');
  const sql = ' SELECT 17 AS marker ',
    description = 'First ' + name;
  const input = { Name: name, Database: database, WorkGroup: workGroup, QueryString: sql };
  const create = async (WorkGroup = workGroup) =>
    (await a.createNamedQuery({ ...input, WorkGroup, Description: description })).NamedQueryId!;
  const target = await create(),
    other = await create();
  const get = async (NamedQueryId = target) => (await a.getNamedQuery({ NamedQueryId })).NamedQuery!;
  const list = async () => (await a.listNamedQueries({ WorkGroup: workGroup })).NamedQueryIds!;
  const before = await list(),
    identity = { NamedQueryId: target };
  if (id === 'named-list') {
    for (const group of [workGroup, empty]) {
      const all = await pages(
        (token) => q.listNamedQueries(e, group, { token, limit: 1 }, s),
        listing(a, 'listNamedQueries', 'NamedQueryIds', { WorkGroup: group }),
      );
      expect(all).toEqual(group === empty ? [] : before);
    }
  } else if (id === 'named-batch') {
    await batch(w, before.slice(0, 1), true);
    await batch(w, before, true);
  } else if (id === 'named-get') {
    const raw = await get();
    expect(await q.getNamedQuery(e, target, s)).toEqual({ ...summary(raw), sql: raw.QueryString });
  } else if (id === 'named-create' || id === 'named-full') {
    const full = id === 'named-full';
    const submit = () => q.createNamedQuery(e, { name, sql, database, workGroup, ...(full && { description }) }, s);
    const ids = [await submit()];
    if (!full) ids.push(await submit());
    expect(new Set([...before, ...ids]).size).toBe(before.length + ids.length);
    for (const key of ids) {
      const got = await get(key);
      expect(got).toMatchObject({ ...input, NamedQueryId: key });
      expect(got.Description).toBe(full ? description : undefined);
    }
    expect(await w.history()).toEqual([]);
  } else if (id === 'named-refused') {
    await a.updateWorkGroup({ WorkGroup: workGroup, State: 'DISABLED' });
    await refusal(a.createNamedQuery(input), () => q.createNamedQuery(e, { name, sql, database, workGroup }, s));
    expect(await list()).toEqual(before);
  } else if (id === 'named-update') {
    await q.updateNamedQuery(e, { id: target, name: name + 'new', sql: 'SELECT 43' }, s);
    expect(await get()).toMatchObject({
      ...input,
      ...identity,
      Description: description,
      Name: name + 'new',
      QueryString: 'SELECT 43',
    });
  } else if (id === 'named-description') {
    for (const value of ['Changed ' + name, '']) {
      await q.updateNamedQuery(e, { id: target, name, sql, description: value }, s);
      expect(await get()).toMatchObject({ ...input, ...identity, Description: value });
    }
  } else {
    const control = await create(empty),
      original = await get(control);
    if (id === 'named-delete') await q.deleteNamedQuery(e, target, s);
    else {
      await a.deleteNamedQuery(identity);
      if (id === 'named-partial') await batch(w, [other, target], true, true);
      else if (id === 'named-missing') await refusal(get(), () => q.getNamedQuery(e, target, s));
      else if (id === 'named-gone')
        await refusal(a.updateNamedQuery({ ...identity, Name: name, QueryString: sql }), () =>
          q.updateNamedQuery(e, { id: target, name, sql }, s),
        );
      else {
        expect(id).toBe('named-delete-removed');
        await refusal(a.deleteNamedQuery(identity), () => q.deleteNamedQuery(e, target, s));
      }
    }
    await absent(get());
    expect(await list()).toEqual([other]);
    expect(await get(other)).toMatchObject({ ...input, NamedQueryId: other });
    expect(await get(control)).toEqual(original);
  }
}
export async function statement(w: Check, id: string) {
  const { a, name, e, s } = w,
    q = await w.api('statements/requests');
  const WorkGroup = await w.group(),
    empty = await w.group(name + 'other');
  const StatementName = name + ':one',
    identity = { WorkGroup, StatementName },
    QueryStatement = ' SELECT ? AS marker ',
    Description = 'Saved ' + name;
  const original = { ...identity, QueryStatement, Description };
  await a.createPreparedStatement(original);
  await a.createPreparedStatement({
    ...original,
    StatementName: StatementName.toUpperCase(),
    QueryStatement: 'SELECT 2',
  });
  const get = async (group = WorkGroup) =>
    (await a.getPreparedStatement({ ...identity, WorkGroup: group })).PreparedStatement!;
  const list = async () => (await a.listPreparedStatements({ WorkGroup })).PreparedStatements!;
  const before = await list(),
    raw = await get();
  if (id === 'statement-list') {
    for (const group of [WorkGroup, empty]) {
      const all = await pages(
        (token) => q.listPreparedStatements(e, group, { token, limit: 1 }, s),
        listing(a, 'listPreparedStatements', 'PreparedStatements', { WorkGroup: group }),
      );
      expect(all).toEqual(group === empty ? [] : before);
    }
  } else if (id === 'statement-get') {
    const detail = await q.getPreparedStatement(e, identity, s);
    expect(detail).toEqual(raw);
    expect(q.executeCommand(detail.StatementName)).toBe('EXECUTE "' + raw.StatementName + '"');
  } else if (id === 'statement-create' || id === 'statement-full') {
    const full = id === 'statement-full',
      next = name + 'new';
    await q.createPreparedStatement(
      e,
      { WorkGroup, StatementName: next, QueryStatement, ...(full && { Description }) },
      s,
    );
    const got = (await a.getPreparedStatement({ WorkGroup, StatementName: next })).PreparedStatement!;
    expect(got).toMatchObject({ WorkGroupName: WorkGroup, StatementName: next, QueryStatement });
    expect(got.Description).toBe(full ? Description : undefined);
    expect(await w.history()).toEqual([]);
  } else if (id === 'statement-refused') {
    const duplicate = { ...identity, QueryStatement: 'SELECT 34' };
    await refusal(a.createPreparedStatement(duplicate), () => q.createPreparedStatement(e, duplicate, s));
    expect(await list()).toEqual(before);
    expect(await get()).toEqual(raw);
  } else if (id === 'statement-update' || id === 'statement-description') {
    const change =
      id === 'statement-update' ? { QueryStatement: 'SELECT 19' } : { QueryStatement, Description: 'Changed ' + name };
    await q.updatePreparedStatement(e, { ...identity, ...change }, s);
    expect(await get()).toMatchObject({ StatementName, WorkGroupName: WorkGroup, Description, ...change });
  } else {
    await a.createPreparedStatement({ ...original, WorkGroup: empty });
    const control = await get(empty);
    if (id === 'statement-delete') await q.deletePreparedStatement(e, identity, s);
    else {
      await a.deletePreparedStatement(identity);
      if (id === 'statement-missing')
        expect(q.isStatementMissing(await refusal(get(), () => q.getPreparedStatement(e, identity, s)))).toBe(true);
      else if (id === 'statement-gone')
        await refusal(a.updatePreparedStatement(original), () => q.updatePreparedStatement(e, original, s));
      else {
        expect(id).toBe('statement-delete-removed');
        await refusal(a.deletePreparedStatement(identity), () => q.deletePreparedStatement(e, identity, s));
      }
    }
    await absent(get());
    expect(await list()).toEqual(before.filter((x) => x.StatementName !== StatementName));
    expect(await get(empty)).toEqual(control);
  }
}
