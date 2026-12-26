// Request checks of Systems Manager's parameters (issue 731, test-criteria.md, "Request scenarios of Systems
// Manager", the file of `api.ts`, `form-api.ts` and `image-choices.ts`; readings S1 to S4). An input of
// `putParameter` is built by the form's own `createInput` and `editInput`, so it has the shape the form sends. A value
// of the emulator's that a line compares (a tier, a key id, a version) is read from the emulator in the run.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { draftModule, formApi, imageSource, seeded, ssmApi } from './services/ssm/ssm-requests';

/** The page the list asks for (`queries.ts`), and one parameter more. */
const LIST_PAGE = 50;

/** The most names the delete control sends in one request (`delete-control.tsx`). */
const DELETE_MOST = 10;

/** The most pages a check follows before it gives up. */
const MOST_PAGES = 1000;

/** A parameter policy of the check's own. */
const EXPIRATION = [{ Type: 'Expiration', Version: '1.0', Attributes: { Timestamp: '2035-01-01T00:00:00.000Z' } }];

function expectExpiration(policies: readonly { PolicyText?: string | undefined }[]) {
  const reported = policies.map(({ PolicyText }) => {
    const policy = JSON.parse(PolicyText ?? 'null') as (typeof EXPIRATION)[number];
    const timestamp = policy?.Attributes?.Timestamp;
    // Require a zone and reject nonzero precision that Date would silently truncate.
    expect(timestamp).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3}0*)?(?:Z|[+-]\d\d:\d\d)$/);
    policy.Attributes.Timestamp = new Date(timestamp).toISOString();
    return policy;
  });
  expect(reported, 'the emulator reports the complete expiration policy list').toEqual(EXPIRATION);
}

test('studio.ssm-request-describe-parameters-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-pages');
  const api = await ssmApi(studio);
  const names: string[] = [];
  for (let n = 0; n <= LIST_PAGE; n++) {
    const name = `${given.prefix}/p-${String(n).padStart(3, '0')}`;
    await given.put(name, n % 2 === 0 ? {} : { Type: 'StringList', Value: 'a,b' });
    names.push(name);
  }

  const seen = new Map<string, { type?: string; tier?: string; version?: number }[]>();
  let token: string | undefined;
  let firstToken: string | undefined;
  let pages = 0;
  do {
    if (pages >= MOST_PAGES) throw new EnvError(`describeParameters did not end in ${String(MOST_PAGES)} pages`);
    const page = await api.describeParameters(studio.endpoint, { MaxResults: LIST_PAGE, NextToken: token }, studio.signal);
    if (pages === 0) firstToken = page.NextToken;
    for (const parameter of page.Parameters ?? []) {
      if (parameter.Name === undefined || !parameter.Name.startsWith(`${given.prefix}/`)) continue;
      seen.set(parameter.Name, [
        ...(seen.get(parameter.Name) ?? []),
        { type: parameter.Type, tier: parameter.Tier, version: parameter.Version },
      ]);
    }
    token = page.NextToken;
    pages += 1;
  } while (token);

  expect(firstToken, 'the first page gives a token').toBeTruthy();
  expect([...seen.keys()].sort(), 'every name is given over the pages').toEqual([...names].sort());
  for (const name of names) {
    const direct = await given.described(name);
    expect(seen.get(name), `${name} is given once, as the emulator reports it`).toEqual([
      { type: direct?.Type, tier: direct?.Tier, version: direct?.Version },
    ]);
  }
});

test('studio.ssm-request-find-parameter', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-find');
  const api = await ssmApi(studio);
  const name = `${given.prefix}/a`;
  await given.put(name, { Description: 'the first of three' });
  await given.put(`${given.prefix}/a-b`);
  await given.put(`${given.prefix}/a/b`);

  const found = await api.findParameter(studio.endpoint, name, studio.signal);
  const direct = await given.described(name);
  expect(direct, 'the emulator holds the parameter').toBeDefined();
  expect(found?.Name, 'that parameter alone').toBe(name);
  expect({
    type: found?.Type,
    tier: found?.Tier,
    version: found?.Version,
    description: found?.Description,
  }).toEqual({
    type: direct?.Type,
    tier: direct?.Tier,
    version: direct?.Version,
    description: direct?.Description,
  });
  expect(found?.Description, 'the description given').toBe('the first of three');

  expect(await api.findParameter(studio.endpoint, `${name}/`, studio.signal), 'a name that only starts others').toBeNull();
  expect(await api.findParameter(studio.endpoint, `${given.prefix}/missing`, studio.signal), 'a name not held').toBeNull();
});

test('studio.ssm-request-put-parameter-as-the-create-form-sends', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-create');
  const api = await ssmApi(studio);
  const form = await formApi(studio);
  const draft = await draftModule(studio);
  const key = await given.key();
  const images = await (await imageSource(studio)).imageChoices(studio.endpoint).read(studio.endpoint, '', undefined, studio.signal);
  const image = images.items[0];
  if (image === undefined) throw new EnvError('imageChoices gave no image: the data type of an image cannot be put');
  const start = (name: string) => draft.initialDraft(given.own(`${given.prefix}/${name}`));
  const put = (input: ReturnType<typeof draft.createInput>) => form.putParameter(studio.endpoint, input, studio.signal);
  const find = (name: string) => api.findParameter(studio.endpoint, name, studio.signal);

  // A String parameter with a description and two tags.
  const text = { ...start('text'), value: 'one', description: 'made by the form' };
  const tags = [
    { key: 'team', value: 'core' },
    { key: 'stage', value: 'local' },
  ];
  const textInput = draft.createInput(text, undefined, undefined, tags);
  expect(textInput.Overwrite, 'the create form does not overwrite').toBe(false);
  await put(textInput);
  expect(await given.value(text.name), 'the value').toBe('one');
  expect((await given.described(text.name))?.Description, 'the description').toBe('made by the form');
  expect(
    (await given.tags(text.name)).map((tag) => `${String(tag.Key)}=${String(tag.Value)}`).sort(),
    'the tags',
  ).toEqual(['stage=local', 'team=core']);

  // A StringList parameter.
  const list = { ...start('list'), type: 'StringList', value: 'a,b,c' };
  await put(draft.createInput(list, undefined, undefined, []));
  expect((await given.described(list.name))?.Type, 'the type').toBe('StringList');
  expect(await given.value(list.name), 'the list').toBe('a,b,c');

  // A SecureString parameter with no key (S3).
  const secure = { ...start('secure'), type: 'SecureString', value: 'kept-secret' };
  await put(draft.createInput(secure, undefined, undefined, []));
  expect(draft.startKeyOf((await find(secure.name)) ?? undefined), 'no key to start an edit from').toBeUndefined();
  expect(await given.value(secure.name), 'the value, decrypted directly').toBe('kept-secret');

  // A SecureString parameter with the key (S3).
  const keyed = { ...start('keyed'), type: 'SecureString', value: 'kept-secret' };
  await put(draft.createInput(keyed, { arn: key }, undefined, []));
  const keyedDirect = await given.described(keyed.name);
  expect(keyedDirect?.KeyId, 'the emulator reports a key').toBeTruthy();
  expect(draft.startKeyOf((await find(keyed.name)) ?? undefined), 'the key the emulator reports').toBe(keyedDirect?.KeyId);

  // The Advanced tier with a policy (S4).
  const advanced = { ...start('advanced'), value: 'one', tier: 'Advanced' };
  await put(draft.createInput(advanced, undefined, draft.policyObjects(JSON.stringify(EXPIRATION)), []));
  expect(draft.initialDraft(advanced.name, (await find(advanced.name)) ?? undefined).tier, 'the tier given').toBe('Advanced');
  const policies = (await given.described(advanced.name))?.Policies ?? [];
  expectExpiration(policies);

  // The Intelligent-Tiering tier: the draft starts on the tier the emulator reports.
  const tiering = { ...start('tiering'), value: 'one', tier: 'Intelligent-Tiering' };
  await put(draft.createInput(tiering, undefined, undefined, []));
  const tieringDraft = draft.initialDraft(tiering.name, (await find(tiering.name)) ?? undefined);
  expect(tieringDraft.tier, 'the tier the emulator reports').toBe((await given.described(tiering.name))?.Tier);
  expect(draft.TIERS, "one of Studio's tiers").toContain(tieringDraft.tier);

  // The data type of an image, with an image the emulator holds as its value.
  const imaged = { ...start('image'), dataType: 'aws:ec2:image', image };
  await put(draft.createInput(imaged, undefined, undefined, []));
  expect((await given.described(imaged.name))?.DataType, 'the data type').toBe('aws:ec2:image');
  expect(await given.value(imaged.name), 'the image id').toBe(image.id);
});

test('studio.ssm-request-put-parameter-as-the-edit-form-sends', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-edit');
  const api = await ssmApi(studio);
  const form = await formApi(studio);
  const draft = await draftModule(studio);
  const text = `${given.prefix}/text`;
  const secure = `${given.prefix}/secure`;
  const standard = `${given.prefix}/standard`;
  await given.put(text, { Value: 'one', Description: 'as it was' });
  await given.put(secure, { Type: 'SecureString', Value: 'kept-secret' });
  await given.put(standard, { Value: 'one' });
  const key = await given.key();
  const put = (input: ReturnType<typeof draft.editInput>) => form.putParameter(studio.endpoint, input, studio.signal);

  // The name, a new value and Overwrite alone.
  const before = await given.described(text);
  const valueOnly = draft.editInput(text, 'two', {}, undefined, undefined);
  expect(Object.keys(valueOnly).sort(), 'the members the form sends').toEqual(['Name', 'Overwrite', 'Value']);
  await put(valueOnly);
  const after = await given.described(text);
  expect(after?.Version, 'the next version').toBe((before?.Version ?? Number.NaN) + 1);
  expect(await given.value(text), 'the new value').toBe('two');
  expect({ description: after?.Description, type: after?.Type, tier: after?.Tier }, 'the rest as it was').toEqual({
    description: before?.Description,
    type: before?.Type,
    tier: before?.Tier,
  });

  // The present value read, and sent again with a changed description.
  const present = await form.getParameterValue(studio.endpoint, text, studio.signal);
  expect(present, 'the value the emulator reports').toBe(await given.value(text));
  await put(draft.editInput(text, present ?? '', { description: 'changed' }, undefined, undefined));
  expect((await given.described(text))?.Description, 'the description').toBe('changed');
  expect(await given.value(text), 'the value unchanged').toBe('two');

  // An empty description.
  await put(draft.editInput(text, present ?? '', { description: '' }, undefined, undefined));
  expect((await given.described(text))?.Description ?? '', 'no description').toBe('');

  // A key chosen, then "Default key" (S3).
  await put(draft.editInput(secure, 'kept-secret', {}, { choice: { arn: key } }, undefined));
  const keyed = await given.described(secure);
  expect(keyed?.KeyId, 'the emulator reports the key').toBe(key);
  expect(
    draft.startKeyOf((await api.findParameter(studio.endpoint, secure, studio.signal)) ?? undefined),
    'the key',
  ).toBe(keyed?.KeyId);
  await put(draft.editInput(secure, 'kept-secret', {}, { choice: undefined }, undefined));
  const unkeyed = await given.described(secure);
  expect(unkeyed?.KeyId, 'the emulator no longer reports the key').not.toBe(key);
  expect(
    draft.startKeyOf((await api.findParameter(studio.endpoint, secure, studio.signal)) ?? undefined),
    'no key',
  ).toBeUndefined();

  // The Advanced tier with a policy, then no policy.
  const policyText = JSON.stringify(EXPIRATION);
  await put(
    draft.editInput(standard, 'one', { tier: 'Advanced', policies: policyText }, undefined, draft.policyObjects(policyText)),
  );
  const raised = await given.described(standard);
  expect(raised?.Tier, 'the tier').toBe('Advanced');
  expectExpiration(raised?.Policies ?? []);
  const cleared = draft.editInput(standard, 'one', { policies: '' }, undefined, undefined);
  expect(cleared.Policies, 'the form sends an empty list of policies').toBe('[]');
  await put(cleared);
  expect((await given.described(standard))?.Policies ?? [], 'no policy').toEqual([]);
});

test('studio.ssm-request-image-choices', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-images');
  const source = (await imageSource(studio)).imageChoices(studio.endpoint);
  const read = await source.read(studio.endpoint, '', undefined, studio.signal);
  const direct = await given.images();
  expect(direct.length, 'the emulator holds an image').toBeGreaterThan(0);
  expect(
    read.items.map((image) => ({ id: image.id, ...(image.name === undefined ? {} : { name: image.name }) })),
    'the ids and names the emulator gives',
  ).toEqual(direct);
});

test('studio.ssm-request-delete-parameter', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-delete');
  const api = await ssmApi(studio);
  const first = `${given.prefix}/first`;
  const second = `${given.prefix}/second`;
  await given.put(first);
  await given.put(second, { Value: 'stays' });
  const secondBefore = await given.described(second);

  await api.deleteParameter(studio.endpoint, first, studio.signal);
  expect(await given.described(first), 'the emulator no longer holds the first').toBeUndefined();
  const secondAfter = await given.described(second);
  expect({ version: secondAfter?.Version, type: secondAfter?.Type }, 'the second is as it was').toEqual({
    version: secondBefore?.Version,
    type: secondBefore?.Type,
  });
  expect(await given.value(second)).toBe('stays');
});

test('studio.ssm-request-delete-parameters', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-deletes');
  const api = await ssmApi(studio);
  const names: string[] = [];
  for (let n = 0; n < DELETE_MOST; n++) {
    const name = `${given.prefix}/d-${String(n).padStart(2, '0')}`;
    await given.put(name);
    names.push(name);
  }
  const gone = names[3]!;
  await given.ssm.deleteParameter({ Name: gone });
  const held = names.filter((name) => name !== gone);

  const answer = await api.deleteParameters(studio.endpoint, names, studio.signal);
  expect([...(answer.DeletedParameters ?? [])].sort(), 'the nine held are named as deleted').toEqual(held);
  expect(answer.InvalidParameters ?? [], 'the one not held is named as not deleted').toEqual([gone]);
  expect(await given.namesUnder(`${given.prefix}/`), 'the emulator lists none of the ten').toEqual([]);
});
