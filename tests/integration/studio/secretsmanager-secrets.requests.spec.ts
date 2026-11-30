// Request checks of Secrets Manager's secrets (issue 731, test-criteria.md, "Request scenarios of Secrets Manager",
// the file of `api.ts` and `lifecycle-api.ts`; reading M1). An input has the shape the list, the create page and the
// lifecycle dialogs give the request function. What the emulator reports is asked of it directly in the run.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import { lifecycleApi, secretDraft, secretsApi, seeded } from './services/secretsmanager/secretsmanager-requests';

/** The page the list asks for (`queries.ts`). */
const LIST_PAGE = 50;

/** The most pages a check follows before it gives up. */
const MOST_PAGES = 1000;

/** How long a check waits for the emulator to purge a secret deleted without recovery; a guard, not a condition. */
const PURGE_BOUND_MS = 30_000;

const time = (date: Date | undefined) => date?.getTime();
const tagsOf = (tags: { Key?: string; Value?: string }[] | undefined) =>
  (tags ?? []).map((tag) => `${String(tag.Key)}=${String(tag.Value)}`).sort();

test('studio.secretsmanager-request-list-secrets-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-pages');
  const api = await secretsApi(studio);
  const names: string[] = [];
  for (let n = 0; n <= LIST_PAGE; n++)
    names.push(
      await given.secret(`${given.prefix}/s-${String(n).padStart(3, '0')}`, { Description: `secret ${String(n)}` }),
    );
  const scheduled = await given.secret(`${given.prefix}/scheduled`);
  await given.sm.deleteSecret({ SecretId: scheduled, RecoveryWindowInDays: 7 });

  const read = async (planned: boolean) => {
    const seen = new Map<string, { description?: string; created?: number; changed?: number; deleted?: number }[]>();
    let token: string | undefined;
    let firstToken: string | undefined;
    let pages = 0;
    do {
      if (pages >= MOST_PAGES) throw new EnvError(`listSecrets did not end in ${String(MOST_PAGES)} pages`);
      const page = await api.listSecrets(
        studio.endpoint,
        { MaxResults: LIST_PAGE, IncludePlannedDeletion: planned, NextToken: token },
        studio.signal,
      );
      if (pages === 0) firstToken = page.NextToken;
      for (const secret of page.SecretList ?? []) {
        if (secret.Name === undefined || !secret.Name.startsWith(`${given.prefix}/`)) continue;
        seen.set(secret.Name, [
          ...(seen.get(secret.Name) ?? []),
          {
            description: secret.Description,
            created: time(secret.CreatedDate),
            changed: time(secret.LastChangedDate),
            deleted: time(secret.DeletedDate),
          },
        ]);
      }
      token = page.NextToken;
      pages += 1;
    } while (token);
    return { seen, firstToken };
  };
  const reported = async (name: string) => {
    const direct = await given.describe(name);
    return {
      description: direct.Description,
      created: time(direct.CreatedDate),
      changed: time(direct.LastChangedDate),
      deleted: time(direct.DeletedDate),
    };
  };

  const without = await read(false);
  expect(without.firstToken, 'the first page gives a token').toBeTruthy();
  expect([...without.seen.keys()].sort(), 'each of the 51 names, and not the scheduled one').toEqual([...names].sort());
  for (const name of names)
    expect(without.seen.get(name), `${name} is given once, as the emulator reports it`).toEqual([await reported(name)]);

  const withPlanned = await read(true);
  expect([...withPlanned.seen.keys()].sort(), 'the scheduled one is given too').toEqual([...names, scheduled].sort());
  const scheduledDirect = await reported(scheduled);
  expect(scheduledDirect.deleted, 'the emulator reports a deletion date for it').toBeDefined();
  expect(withPlanned.seen.get(scheduled), 'with the deletion date the emulator reports').toEqual([scheduledDirect]);
});

test('studio.secretsmanager-request-create-secret', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-create');
  const api = await secretsApi(studio);
  const life = await lifecycleApi(studio);
  const draft = await secretDraft(studio);
  const key = await given.key();

  // A name and a string alone.
  const plain = given.own(`${given.prefix}/plain`);
  const text = await draft.secretValueInput({ format: 'string', text: 'first value', file: undefined }, studio.signal);
  await life.createSecret(studio.endpoint, { Name: plain, ...text }, studio.signal);
  const described = await api.describeSecret(studio.endpoint, plain, studio.signal);
  expect(described.Name, 'the name').toBe(plain);
  expect(described.ARN, 'an ARN').toBe((await given.describe(plain)).ARN);
  expect(described.ARN, 'an ARN').toBeTruthy();
  expect([undefined, draft.DEFAULT_KEY_ALIAS], 'no key, or the default key (M1)').toContainEqual(described.KmsKeyId);
  expect((await api.getSecretValue(studio.endpoint, { SecretId: plain }, studio.signal)).SecretString, 'the string').toBe(
    'first value',
  );

  // A string, a description, the key and two tags.
  const full = given.own(`${given.prefix}/full`);
  await life.createSecret(
    studio.endpoint,
    {
      Name: full,
      ...text,
      Description: 'made by the create page',
      KmsKeyId: key,
      Tags: [
        { Key: 'team', Value: 'core' },
        { Key: 'stage', Value: 'local' },
      ],
    },
    studio.signal,
  );
  const fullDescribed = await api.describeSecret(studio.endpoint, full, studio.signal);
  const fullDirect = await given.describe(full);
  expect(fullDescribed.Description, 'the description').toBe('made by the create page');
  expect(tagsOf(fullDescribed.Tags), 'the tags').toEqual(['stage=local', 'team=core']);
  expect(fullDirect.KmsKeyId, 'the emulator reports a key').toBeTruthy();
  expect(fullDescribed.KmsKeyId, 'the key the emulator reports').toBe(fullDirect.KmsKeyId);

  // Bytes and no string.
  const binary = given.own(`${given.prefix}/binary`);
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  const file = await draft.secretValueInput(
    { format: 'binary', text: '', file: new File([bytes], 'value.bin') },
    studio.signal,
  );
  await life.createSecret(studio.endpoint, { Name: binary, ...file }, studio.signal);
  const value = await api.getSecretValue(studio.endpoint, { SecretId: binary }, studio.signal);
  expect(Array.from(value.SecretBinary ?? []), 'those bytes').toEqual(Array.from(bytes));
  expect(value.SecretString, 'no string').toBeUndefined();
});

test('studio.secretsmanager-request-random-password', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-password');
  const api = await secretsApi(studio);
  const life = await lifecycleApi(studio);

  const { RandomPassword: password } = await life.getRandomPassword(studio.endpoint, {}, studio.signal);
  expect(typeof password, 'a text').toBe('string');
  expect((password ?? '').length, 'of at least one character').toBeGreaterThan(0);

  const name = given.own(`${given.prefix}/generated`);
  await life.createSecret(studio.endpoint, { Name: name, SecretString: password }, studio.signal);
  expect((await api.getSecretValue(studio.endpoint, { SecretId: name }, studio.signal)).SecretString, 'given back').toBe(
    password,
  );
  expect((await given.value(name)).SecretString, 'directly too').toBe(password);
});

test('studio.secretsmanager-request-update-secret', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-update');
  const api = await secretsApi(studio);
  const life = await lifecycleApi(studio);
  const draft = await secretDraft(studio);
  const name = await given.secret(`${given.prefix}/updated`, { Description: 'as it was' });
  const key = await given.key();

  await life.updateSecret(studio.endpoint, { SecretId: name, Description: 'changed' }, studio.signal);
  expect((await given.describe(name)).Description, 'the emulator reports the description').toBe('changed');
  expect((await api.describeSecret(studio.endpoint, name, studio.signal)).Description, 'the description').toBe('changed');

  await life.updateSecret(studio.endpoint, { SecretId: name, KmsKeyId: key }, studio.signal);
  const keyed = await given.describe(name);
  expect(keyed.KmsKeyId, 'the emulator reports a key').toBeTruthy();
  const keyedRead = await api.describeSecret(studio.endpoint, name, studio.signal);
  expect(keyedRead.KmsKeyId, 'the key the emulator reports').toBe(keyed.KmsKeyId);
  expect(keyedRead.KmsKeyId, 'not the default key').not.toBe(draft.DEFAULT_KEY_ALIAS);

  await life.updateSecret(studio.endpoint, { SecretId: name, KmsKeyId: '' }, studio.signal);
  expect(
    [undefined, draft.DEFAULT_KEY_ALIAS],
    'no key, or the default key (M1)',
  ).toContainEqual((await api.describeSecret(studio.endpoint, name, studio.signal)).KmsKeyId);
});

test('studio.secretsmanager-request-put-secret-value', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-put');
  const api = await secretsApi(studio);
  const life = await lifecycleApi(studio);
  const name = await given.secret(`${given.prefix}/valued`, { SecretString: 'first value' });

  await life.putSecretValue(studio.endpoint, { SecretId: name, SecretString: 'second value' }, studio.signal);
  const read = await api.getSecretValue(studio.endpoint, { SecretId: name }, studio.signal);
  const direct = await given.value(name);
  expect(read.SecretString, 'the new string').toBe('second value');
  expect(direct.VersionId, 'the emulator reports a current version').toBeTruthy();
  expect(read.VersionId, 'in the version the emulator reports as the current one').toBe(direct.VersionId);

  const bytes = new Uint8Array([9, 8, 7, 0, 255]);
  await life.putSecretValue(studio.endpoint, { SecretId: name, SecretBinary: bytes }, studio.signal);
  const binary = await api.getSecretValue(studio.endpoint, { SecretId: name }, studio.signal);
  expect(Array.from(binary.SecretBinary ?? []), 'the bytes').toEqual(Array.from(bytes));
  expect(Array.from((await given.value(name)).SecretBinary ?? []), 'directly too').toEqual(Array.from(bytes));
});

test('studio.secretsmanager-request-tags', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-tags');
  const api = await secretsApi(studio);
  const life = await lifecycleApi(studio);
  const name = await given.secret(`${given.prefix}/tagged`);
  const read = async () => tagsOf((await api.describeSecret(studio.endpoint, name, studio.signal)).Tags);

  await life.tagResource(studio.endpoint, { SecretId: name, Tags: [{ Key: 'team', Value: 'core' }] }, studio.signal);
  expect(await read(), 'the tag').toEqual(['team=core']);
  await life.tagResource(studio.endpoint, { SecretId: name, Tags: [{ Key: 'team', Value: 'platform' }] }, studio.signal);
  expect(await read(), 'one tag of the key, the new value').toEqual(['team=platform']);
  expect(tagsOf((await given.describe(name)).Tags), 'directly too').toEqual(['team=platform']);

  await life.untagResource(studio.endpoint, { SecretId: name, TagKeys: ['team'] }, studio.signal);
  expect(await read(), 'no tag').toEqual([]);
  expect(tagsOf((await given.describe(name)).Tags), 'directly too').toEqual([]);
});

test('studio.secretsmanager-request-delete-and-restore', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-delete');
  const api = await secretsApi(studio);
  const life = await lifecycleApi(studio);
  const first = await given.secret(`${given.prefix}/first`);
  const second = await given.secret(`${given.prefix}/second`);

  await life.deleteSecret(studio.endpoint, { SecretId: first, RecoveryWindowInDays: 7 }, studio.signal);
  const scheduled = await given.describe(first);
  expect(scheduled.DeletedDate, 'the emulator reports a deletion date').toBeDefined();
  expect(time((await api.describeSecret(studio.endpoint, first, studio.signal)).DeletedDate), 'that date').toBe(
    time(scheduled.DeletedDate),
  );

  await life.restoreSecret(studio.endpoint, { SecretId: first }, studio.signal);
  expect((await api.describeSecret(studio.endpoint, first, studio.signal)).DeletedDate, 'no deletion date').toBeUndefined();
  expect((await given.describe(first)).DeletedDate, 'directly too').toBeUndefined();

  await life.deleteSecret(studio.endpoint, { SecretId: second, ForceDeleteWithoutRecovery: true }, studio.signal);
  const purged = await waitFor(PURGE_BOUND_MS, async () =>
    (await given.listed(true)).some((secret) => secret.Name === second) ? undefined : true,
  );
  expect(purged, 'the emulator comes to list no secret of that name, planned deletions included').toBe(true);
  expect(
    (await given.listed(true)).some((secret) => secret.Name === first),
    'the first is still held',
  ).toBe(true);
});
