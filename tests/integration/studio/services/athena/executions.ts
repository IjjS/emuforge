import { randomUUID } from 'node:crypto';
import { expect } from '../../support/check';
import { type Check, batch, listing, pages, refusal } from './check';
import { absent, type Data } from './direct';
import { key } from './choices';

export async function executions(w: Check, id: string) {
  const { a, name, e, s } = w,
    r = await w.api('executions/requests');
  await w.bucket();
  // CTAS can choose its own table location only without enforced work group output.
  const Configuration = id === 'manifest' ? { ...w.output, EnforceWorkGroupConfiguration: false } : w.output;
  await w.group(name, { Configuration });
  const empty = await w.group(name + 'empty');
  if (id === 'history' || id === 'execution-batch') {
    await w.seed('SELECT 1');
    await w.seed('SELECT 2');
    if (id === 'history') {
      for (const workGroup of [name, empty]) {
        const all = await pages(
          (token) => r.listQueryExecutions(e, { workGroup, token, limit: 1 }, s),
          listing(a, 'listQueryExecutions', 'QueryExecutionIds', { WorkGroup: workGroup }),
        );
        expect(all).toEqual(workGroup === empty ? [] : await w.history());
      }
    } else {
      const ids = await w.history();
      await batch(w, ids.slice(0, 1));
      await batch(w, ids);
    }
    return;
  }
  if (id === 'execution-missing') {
    const missing = randomUUID();
    await refusal(a.getQueryExecution({ QueryExecutionId: missing }), () => r.getQueryExecution(e, missing, s));
    return;
  }
  async function draft(QueryExecutionId: string, failed: boolean) {
    const q = await r.getQueryExecution(e, QueryExecutionId, s),
      raw = (await a.getQueryExecution({ QueryExecutionId })).QueryExecution!;
    expect(q).toEqual(raw);
    expect(r.executionPhase(q.Status.State)).toBe(failed ? 'failed' : 'succeeded');
    expect(r.canStopQueryExecution(q.Status.State)).toBe(false);
    if (failed) expect(r.hasDiagnostics(q.Status)).toBe(true);
    const { Catalog, Database } = raw.QueryExecutionContext ?? {};
    expect(r.queryExecutionDraft(q)).toStrictEqual({
      kind: 'execution',
      sql: raw.Query,
      workGroup: raw.WorkGroup,
      ...(Catalog !== undefined && { catalog: Catalog }),
      ...(Database !== undefined && { database: Database }),
      ...(raw.ExecutionParameters !== undefined && { parameters: raw.ExecutionParameters }),
    });
  }
  if (id === 'execution') {
    const Database = await w.database();
    const query = await w.seed('SELECT ? AS first_value, ? AS second_value', {
      QueryExecutionContext: { Catalog: 'AwsDataCatalog', Database },
      ExecutionParameters: ['12', '34'],
      ResultReuseConfiguration: { ResultReuseByAgeConfiguration: { Enabled: true, MaxAgeInMinutes: 12 } },
    });
    await draft(query, false);
    expect(await values(w, query)).toEqual(['12', '34']);
    return;
  }
  const failed = id === 'execution-failed' || id === 'rows-failed';
  let sql = failed ? 'SELECT * FROM ' + name : 'SELECT 1 AS marker';
  if (id === 'rows') sql = "SELECT * FROM (VALUES (1,'a'),(2,NULL),(3,'')) AS t(id,label)";
  if (id === 'rows-empty') sql = 'CREATE DATABASE ' + name;
  if (id === 'manifest')
    sql =
      'CREATE TABLE ' +
      (await w.database()) +
      ".results WITH (external_location='" +
      w.location +
      "ctas/') AS SELECT 1 AS id";
  const query = await w.seed(sql, {}, failed),
    identity = { QueryExecutionId: query };
  if (id === 'execution-failed') {
    await draft(query, true);
    const db = name + 'missing',
      second = await w.seed('SELECT * FROM t', { QueryExecutionContext: { Database: db } }, true);
    const q = (await a.getQueryExecution({ QueryExecutionId: second })).QueryExecution!;
    expect(q.QueryExecutionContext).toEqual({ Database: db });
    await draft(second, true);
    return;
  }
  if (id === 'execution-partial') {
    const gone = await w.seed(sql, { WorkGroup: await w.group(name + 'gone', { Configuration: w.output }) });
    await a.deleteWorkGroup({ WorkGroup: name + 'gone', RecursiveDeleteOption: true });
    await absent(a.getQueryExecution({ QueryExecutionId: gone }));
    await batch(w, [query, gone], false, true);
    return;
  }
  if (id.endsWith('-removed')) {
    const control = await w.seed(sql, { WorkGroup: await w.group(name + 'control', { Configuration: w.output }) });
    await a.deleteWorkGroup({ WorkGroup: name, RecursiveDeleteOption: true });
    if (id === 'stop-removed') await refusal(a.stopQueryExecution(identity), () => r.stopQueryExecution(e, query, s));
    else await refusal(a.getQueryRuntimeStatistics(identity), () => r.getQueryRuntimeStatistics(e, query, s));
    await absent(a.getQueryExecution(identity));
    expect(await w.history(name + 'control')).toEqual([control]);
    return;
  }
  if (id === 'runtime') {
    expect(await r.getQueryRuntimeStatistics(e, query, s)).toEqual(
      (await a.getQueryRuntimeStatistics(identity)).QueryRuntimeStatistics,
    );
    return;
  }
  if (id === 'stop') {
    const before = await w.finish(query);
    await r.stopQueryExecution(e, query, s);
    w.wire('StopQueryExecution', identity);
    expect((await a.getQueryExecution(identity)).QueryExecution?.Status).toEqual(before.Status);
    return;
  }
  const mode = id.startsWith('manifest') ? 'manifest' : 'rows',
    limit = 1;
  const read = async (token?: string) => {
    const count = w.bodies('GetQueryResults').length;
    try {
      return await r.getQueryResults(e, { id: query, mode, limit, token }, s);
    } finally {
      expect(w.bodies('GetQueryResults')).toHaveLength(count + 1);
      w.wire('GetQueryResults', {
        ...identity,
        MaxResults: limit,
        ...(token !== undefined && { NextToken: token }),
        ...(mode === 'manifest' && { QueryResultType: 'DATA_MANIFEST' }),
      });
    }
  };
  const direct = (NextToken?: string) =>
    a.getQueryResults({
      ...identity,
      MaxResults: limit,
      NextToken,
      ...(mode === 'manifest' && { QueryResultType: 'DATA_MANIFEST' as const }),
    });
  if (failed || id === 'manifest-refused') {
    await refusal(direct(), () => read());
    return;
  }
  let page: Data;
  const rows = await pages(
    async (token) => {
      page = await read(token);
      return { items: page.rows, next: page.next };
    },
    async (token) => {
      const raw = await direct(token);
      expect(page.updateCount).toBe(raw.UpdateCount);
      expect(page.columns).toEqual(raw.ResultSet?.ResultSetMetadata?.ColumnInfo ?? []);
      for (const row of raw.ResultSet?.Rows ?? [])
        for (const cell of row.Data ?? []) {
          const v = cell.VarCharValue;
          expect(r.resultCell(cell)).toEqual(
            v === undefined ? { kind: 'null' } : v === '' ? { kind: 'empty' } : { kind: 'text', text: v },
          );
        }
      return { items: raw.ResultSet?.Rows, next: raw.NextToken };
    },
  );
  if (id === 'rows-empty') expect(rows).toEqual([]);
  else expect(rows.length).toBeGreaterThan(0);
}
async function values(w: Check, QueryExecutionId: string) {
  const rows = (await w.a.getQueryResults({ QueryExecutionId })).ResultSet!.Rows!;
  return rows.at(-1)!.Data!.map((x) => x.VarCharValue);
}
export async function run(w: Check, id: string) {
  const { a, name: WorkGroup, location, e, s } = w;
  const { startQueryExecution } = await w.api('run/start-query-execution');
  await w.bucket();
  const groupFields = { Configuration: { ...w.output, EnforceWorkGroupConfiguration: id === 'run-enforced' } };
  await w.group(WorkGroup, id === 'run-refused' ? {} : groupFields);
  if (id === 'run-disabled') await a.updateWorkGroup({ WorkGroup, State: 'DISABLED' });
  const submit = (input: Data) => startQueryExecution(e, input, s);
  if (['run-disabled', 'run-refused', 'run-malformed'].includes(id)) {
    const input = { WorkGroup, QueryString: id === 'run-malformed' ? 'SELEC 1' : 'SELECT 1' };
    const before = await w.history();
    await refusal(a.startQueryExecution(input), () => submit(input));
    expect(await w.history()).toEqual(before);
    return;
  }
  const parameters = ['17', '29'],
    parameterized = 'SELECT ? AS left_value, ? AS right_value';
  async function verify(input: { QueryString: string; WorkGroup: string } & Data, expected: string[]) {
    const query = await submit(input);
    w.wire('StartQueryExecution', input, true);
    const q = await w.finish(query);
    expect(q).toMatchObject({ QueryExecutionId: query, WorkGroup, Query: input.QueryString });
    expect(await values(w, query)).toEqual(expected);
    // The service chooses defaults and folds catalog names. Compare two completed submissions.
    // Give each reuse comparison a separate group with the same initially empty history.
    const comparison = input.ResultReuseConfiguration
      ? { ...input, WorkGroup: await w.group(WorkGroup + 'direct', groupFields) }
      : input;
    const direct = await w.seed(input.QueryString, comparison),
      other = await w.finish(direct);
    const settings = (x: Data) => ({
      context: x.QueryExecutionContext,
      reuse: x.ResultReuseConfiguration,
      outcome: x.Statistics?.ResultReuseInformation,
      managed: x.ManagedQueryResultsConfiguration,
      result: {
        ...x.ResultConfiguration,
        OutputLocation: x.ResultConfiguration?.OutputLocation?.replace(x.QueryExecutionId, '<id>'),
      },
    });
    expect(settings(q)).toEqual(settings(other));
    const prefix = id === 'run-enforced' ? location : (input.ResultConfiguration?.OutputLocation ?? location);
    expect(q.ResultConfiguration?.OutputLocation?.startsWith(prefix)).toBe(true);
    return query;
  }
  if (id === 'run-prepared') {
    const pair = [WorkGroup, WorkGroup.toUpperCase()];
    for (const [i, StatementName] of pair.entries())
      await a.createPreparedStatement({
        WorkGroup,
        StatementName,
        QueryStatement: 'SELECT ' + (100 + i) + ' AS marker, ? AS left_value, ? AS right_value',
      });
    for (const [i, statement] of pair.entries())
      await verify({ WorkGroup, QueryString: 'EXECUTE "' + statement + '"', ExecutionParameters: parameters }, [
        String(100 + i),
        ...parameters,
      ]);
    return;
  }
  const input: Data & { WorkGroup: string; QueryString: string } = { WorkGroup, QueryString: 'SELECT 11 AS marker' };
  const full = id === 'run-full';
  if (full || id === 'run-parameters') {
    input.QueryString = parameterized;
    input.ExecutionParameters = parameters;
  }
  if (full || ['run-catalog', 'run-catalog-only', 'run-context'].includes(id))
    input.QueryExecutionContext = {
      Catalog: 'AwsDataCatalog',
      ...((full || id === 'run-context') && { Database: await w.database() }),
    };
  const result: Data = {};
  if (full || ['run-location', 'run-catalog', 'run-enforced'].includes(id))
    result.OutputLocation = location + 'client/';
  if (full || id === 'run-owner') result.ExpectedBucketOwner = await w.account();
  if (full || id === 'run-acl') result.AclConfiguration = { S3AclOption: 'BUCKET_OWNER_FULL_CONTROL' };
  if (full || id === 'run-key')
    result.EncryptionConfiguration = { EncryptionOption: 'SSE_KMS', KmsKey: (await key(w)).Arn };
  if (id === 'run-enforced' || id === 'run-mode') result.EncryptionConfiguration = { EncryptionOption: 'SSE_S3' };
  if (Object.keys(result).length) input.ResultConfiguration = result;
  if (full || id.startsWith('run-reuse') || id === 'run-enforced') {
    const age = id === 'run-reuse' ? 0 : full || id === 'run-reuse-off-age' ? 10 : undefined;
    input.ResultReuseConfiguration = {
      ResultReuseByAgeConfiguration: {
        Enabled: !id.includes('off') && id !== 'run-enforced',
        ...(age !== undefined && { MaxAgeInMinutes: age }),
      },
    };
  }
  const first = await verify(input, input.ExecutionParameters ?? ['11']);
  if (id === 'run') expect(await verify(input, ['11'])).not.toBe(first);
}
