// Request checks of a function's versions and aliases (issue 730, test-criteria.md, "Request scenarios of Lambda",
// the file of `version-api.ts`).

import { expect, test } from './support/request-check';
import { lambdaDirect, settledFunction, shownDirect, type Direct } from './services/lambda/lambda';
import {
  lambdaApi,
  markerNode,
  NODE_HANDLER,
  NODE_RUNTIME,
  seeded,
  versionApi,
} from './services/lambda/lambda-requests';

/** The body of a direct call a check compares with or arranges its Given by. */
function body(answer: Direct, what: string): string {
  if ('error' in answer || answer.status < 200 || answer.status >= 300)
    throw new Error(`${what}: ${shownDirect(answer)}`);
  return answer.body;
}

test('studio.lambda-request-publish-version', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-publish');
  const releases = await versionApi(studio);
  const name = `${prefix}-fn`;
  await seed.function(name);
  const directVersions = async () =>
    (
      JSON.parse(
        body(
          await lambdaDirect(ctx, port, 'GET', ['2015-03-31', 'functions', name, 'versions']),
          'direct ListVersionsByFunction',
        ),
      ) as { Versions: { Version: string }[] }
    ).Versions.map((entry) => entry.Version);
  const editable = await directVersions();
  expect(editable.length, 'before a version is published the emulator lists the editable one alone').toBe(1);

  const result = await releases.changeRelease(studio.endpoint, name, { operation: 'PublishVersion' }, studio.signal);
  const listed = await directVersions();
  expect(listed, "the result's version is one the emulator lists").toContain(result.version);
  expect(editable, 'and it is not the editable one').not.toContain(result.version);
  const versions = (await releases.listVersions(studio.endpoint, name, studio.signal)).map((entry) => entry.version);
  expect(versions, 'listVersions gives the versions a direct ListVersionsByFunction gives').toEqual(listed);
  expect(versions, 'the editable one among them').toContain(editable[0]);
});

test('studio.lambda-request-aliases', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-alias');
  const api = await lambdaApi(studio);
  const releases = await versionApi(studio);
  const name = `${prefix}-fn`;
  const base = ['2015-03-31', 'functions', name];
  await seed.function(name, { runtime: NODE_RUNTIME, code: { zip: markerNode('first'), handler: NODE_HANDLER } });
  const publish = async () =>
    (
      JSON.parse(
        body(await lambdaDirect(ctx, port, 'POST', [...base, 'versions'], {}, {}), 'direct PublishVersion'),
      ) as { Version: string }
    ).Version;
  const first = await publish();
  body(
    await lambdaDirect(ctx, port, 'PUT', [...base, 'code'], {}, { ZipFile: markerNode('second').toString('base64') }),
    'direct UpdateFunctionCode',
  );
  await settledFunction(ctx, port, name, 'given');
  const second = await publish();
  expect(second, 'two versions are published').not.toBe(first);
  const directAliases = async () =>
    (
      JSON.parse(body(await lambdaDirect(ctx, port, 'GET', [...base, 'aliases']), 'direct ListAliases')) as {
        Aliases: { Name: string; FunctionVersion: string }[];
      }
    ).Aliases.map((alias) => ({ name: alias.Name, version: alias.FunctionVersion }));
  const listed = () => releases.listAliases(studio.endpoint, name, studio.signal);
  const marker = async (qualifier: string) =>
    JSON.parse((await api.invoke(studio.endpoint, name, '{}', studio.signal, qualifier)).payload) as unknown;

  await releases.changeRelease(
    studio.endpoint,
    name,
    { operation: 'CreateAlias', alias: { name: 'live', version: first } },
    studio.signal,
  );
  expect(await directAliases(), 'the emulator reports the alias with the first version').toEqual([
    { name: 'live', version: first },
  ]);
  expect(await listed(), 'listAliases gives it').toEqual(await directAliases());
  expect(await marker(first), "invoke with the first version answers from that version's code").toEqual({
    marker: 'first',
  });
  expect(await marker('live'), 'and with the alias of the first version').toEqual({ marker: 'first' });

  await releases.changeRelease(
    studio.endpoint,
    name,
    { operation: 'UpdateAlias', alias: { name: 'live', version: second } },
    studio.signal,
  );
  expect(await directAliases(), 'the emulator reports the alias with the second version').toEqual([
    { name: 'live', version: second },
  ]);
  expect(await listed(), 'listAliases gives it').toEqual(await directAliases());
  expect(await marker(second), "invoke with the second version answers from that version's code").toEqual({
    marker: 'second',
  });
  expect(await marker('live'), 'and with the alias, now of the second version').toEqual({ marker: 'second' });

  await releases.changeRelease(studio.endpoint, name, { operation: 'DeleteAlias', name: 'live' }, studio.signal);
  expect(await directAliases(), 'the emulator reports no alias').toEqual([]);
  expect(await listed(), 'listAliases gives none').toEqual([]);
});

// Issue 680 (test-criteria/lambda.md): the descriptions the alias dialog reads and sends.
test('studio.lambda-request-alias-description', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-aliasd');
  const releases = await versionApi(studio);
  const name = `${prefix}-fn`;
  const base = ['2015-03-31', 'functions', name];
  await seed.function(name, { runtime: NODE_RUNTIME, code: { zip: markerNode('first'), handler: NODE_HANDLER } });
  const publish = async (input: object) =>
    (
      JSON.parse(
        body(await lambdaDirect(ctx, port, 'POST', [...base, 'versions'], {}, input), 'direct PublishVersion'),
      ) as { Version: string }
    ).Version;
  const first = await publish({});
  body(
    await lambdaDirect(ctx, port, 'PUT', [...base, 'code'], {}, { ZipFile: markerNode('second').toString('base64') }),
    'direct UpdateFunctionCode',
  );
  await settledFunction(ctx, port, name, 'given');
  const second = await publish({ Description: 'The second version' });
  expect(second, 'two versions are published').not.toBe(first);

  // The versions' read: each with the description the emulator reports, absent where it reports none.
  const directVersions = (
    JSON.parse(
      body(await lambdaDirect(ctx, port, 'GET', [...base, 'versions']), 'direct ListVersionsByFunction'),
    ) as { Versions: { Version: string; Description?: string }[] }
  ).Versions;
  expect(
    directVersions.find((entry) => entry.Version === second)?.Description,
    'the emulator reports the description of the second version',
  ).toBe('The second version');
  expect(
    (await releases.listVersions(studio.endpoint, name, studio.signal)).map((entry) => ({
      version: entry.version,
      description: entry.description ?? '',
    })),
    'listVersions gives each version with the description the emulator reports',
  ).toEqual(directVersions.map((entry) => ({ version: entry.Version, description: entry.Description ?? '' })));

  const directAlias = async () =>
    JSON.parse(body(await lambdaDirect(ctx, port, 'GET', [...base, 'aliases', 'live']), 'direct GetAlias')) as {
      Name: string;
      FunctionVersion: string;
      Description?: string;
    };

  // What the dialog gives for a new alias with a description.
  const created = { name: 'live', version: second, description: 'Serves the second version' };
  const result = await releases.changeRelease(
    studio.endpoint,
    name,
    { operation: 'CreateAlias', alias: created },
    studio.signal,
  );
  expect(result.alias, "the result's alias").toEqual(created);
  expect((await directAlias()).Description, 'the emulator reports the description').toBe(created.description);
  expect(await releases.listAliases(studio.endpoint, name, studio.signal), 'the alias as the tab reads it').toEqual([
    created,
  ]);

  // What the dialog gives when the description is emptied: the alias as it was read, and the same without one.
  await releases.changeRelease(
    studio.endpoint,
    name,
    { operation: 'UpdateAlias', alias: { name: 'live', version: second, description: '' }, previous: created },
    studio.signal,
  );
  const after = await directAlias();
  expect(after.Description ?? '', 'the emulator reports no description').toBe('');
  expect(after.FunctionVersion, 'and the same version').toBe(second);
  expect(await releases.listAliases(studio.endpoint, name, studio.signal), 'the alias as the tab reads it').toEqual([
    { name: 'live', version: second },
  ]);
});
