// Request checks of what a parameter's page reads and changes beside its value (issue 731, test-criteria.md,
// "Request scenarios of Systems Manager", the file of `version-api.ts` and `resource-api.ts`; readings S7, S8, S11).
// A label the emulator refuses is found in the run, by asking the emulator directly; the checks hold none.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { resourceApi, seeded, versionApi } from './services/ssm/ssm-requests';

/** The versions `getParameterHistory` asks for in one page (`version-api.ts`). */
const HISTORY_PAGE = 50;

const sorted = (labels: readonly string[] | undefined) => [...(labels ?? [])].sort();

test('studio.ssm-request-parameter-history', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-history');
  const api = await versionApi(studio);
  const secure = `${given.prefix}/secure`;
  const text = `${given.prefix}/text`;
  await given.put(secure, { Type: 'SecureString', Value: 'first-secret' });
  await given.put(secure, { Type: 'SecureString', Value: 'second-secret', Overwrite: true });
  await given.put(text, { Value: 'plain' });

  const history = await api.getParameterHistory(studio.endpoint, secure, undefined, studio.signal);
  const direct = await given.history(secure);
  expect(direct.length, 'the emulator reports two versions').toBe(2);
  expect(
    history.items.map((version) => ({ version: version.Version, type: version.Type, labels: sorted(version.Labels) })),
    'the versions, as the emulator reports them',
  ).toEqual(direct.map((version) => ({ version: version.Version, type: version.Type, labels: sorted(version.Labels) })));
  expect(history.next, 'no further page').toBeUndefined();

  const [older, newer] = [...direct].sort((a, b) => (a.Version ?? 0) - (b.Version ?? 0));
  expect(await api.getParameterValue(studio.endpoint, secure, true, studio.signal), 'the present value').toBe('second-secret');
  expect(
    await api.getParameterValue(studio.endpoint, `${secure}:${String(older?.Version)}`, true, studio.signal),
    'the value of the first version',
  ).toBe('first-secret');
  expect(
    await api.getParameterValue(studio.endpoint, `${secure}:${String(newer?.Version)}`, true, studio.signal),
    'the value of the second version',
  ).toBe('second-secret');
  expect(
    await api.getParameterValue(studio.endpoint, secure, false, studio.signal),
    'not decrypted, the value is not the one put',
  ).not.toBe('second-secret');
  expect(await api.getParameterValue(studio.endpoint, text, false, studio.signal), 'a String value').toBe('plain');
});

test('studio.ssm-request-parameter-history-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-versions');
  const api = await versionApi(studio);
  const name = `${given.prefix}/versions`;
  for (let n = 0; n <= HISTORY_PAGE; n++) await given.put(name, { Value: `value ${String(n)}`, Overwrite: n > 0 });

  const first = await api.getParameterHistory(studio.endpoint, name, undefined, studio.signal);
  const directFirst = await given.historyPage(name, HISTORY_PAGE);
  expect(first.items.map((version) => version.Version), 'the first page').toEqual(
    directFirst.versions.map((version) => version.Version),
  );
  expect(first.next, 'the first page gives a token').toBeTruthy();
  const second = await api.getParameterHistory(studio.endpoint, name, first.next, studio.signal);
  const directSecond = await given.historyPage(name, HISTORY_PAGE, first.next);
  expect(second.items.map((version) => version.Version), 'the second page, with the token the first gave').toEqual(
    directSecond.versions.map((version) => version.Version),
  );
  expect(second.next, 'no third page').toBeUndefined();

  const all = [...first.items, ...second.items].map((version) => version.Version);
  expect(all.length, 'one more version than a page').toBe(HISTORY_PAGE + 1);
  expect(new Set(all).size, 'each version once').toBe(all.length);
  expect([...all].sort((a, b) => a - b), 'every version the emulator holds').toEqual(
    (await given.history(name)).map((version) => version.Version ?? Number.NaN).sort((a, b) => a - b),
  );
});

test('studio.ssm-request-version-labels', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-labels');
  const api = await versionApi(studio);
  const name = `${given.prefix}/labelled`;
  await given.put(name, { Value: 'one' });
  await given.put(name, { Value: 'two', Overwrite: true });
  const versions = (await given.history(name)).map((version) => version.Version ?? Number.NaN).sort((a, b) => a - b);
  const first = versions[0]!;

  // A label the emulator refuses, found by asking it: candidates of the check's own on a second parameter.
  const other = `${given.prefix}/candidates`;
  const otherVersion = (await given.put(other)).Version ?? 1;
  const candidates = ['aws-candidate', 'ssm-candidate', '1candidate', 'with space', 'with/slash'];
  const asked = await given.ssm.labelParameterVersion({ Name: other, ParameterVersion: otherVersion, Labels: candidates });
  const refused = asked.InvalidLabels?.[0];
  if (refused === undefined)
    throw new EnvError(`the emulator refused none of the candidate labels ${JSON.stringify(candidates)}`);
  ctx.log(`the emulator names ${JSON.stringify(asked.InvalidLabels)} in InvalidLabels; the check uses ${refused}`);

  const labelsOf = async (version: number) =>
    sorted((await given.history(name)).find((entry) => entry.Version === version)?.Labels);

  const two = await api.addVersionLabels(studio.endpoint, name, first, ['stable', 'checked'], studio.signal);
  expect(two, 'both applied, none rejected').toEqual({ applied: ['stable', 'checked'], rejected: [], version: first });
  expect(await labelsOf(first), 'the emulator reports both on the version').toEqual(['checked', 'stable']);

  const mixed = await api.addVersionLabels(studio.endpoint, name, first, ['third', refused], studio.signal);
  expect(mixed, 'the third applied, the refused one rejected').toEqual({
    applied: ['third'],
    rejected: [refused],
    version: first,
  });
  expect(await labelsOf(first), 'the third and not the refused one').toEqual(['checked', 'stable', 'third']);

  await api.removeVersionLabels(studio.endpoint, name, first, ['stable'], studio.signal);
  expect(await labelsOf(first), 'the label is gone, the others stay').toEqual(['checked', 'third']);
});

test('studio.ssm-request-parameter-tags', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-tags');
  const api = await resourceApi(studio);
  const name = `${given.prefix}/tagged`;
  await given.put(name);
  const pairs = (tags: { Key?: string; Value?: string }[]) => tags.map((tag) => ({ Key: tag.Key, Value: tag.Value }));

  expect(await api.listParameterTags(studio.endpoint, name, studio.signal), 'no tag').toEqual([]);

  await api.addParameterTag(studio.endpoint, name, { Key: 'team', Value: 'core' }, studio.signal);
  expect(pairs(await given.tags(name)), 'the emulator reports the tag').toEqual([{ Key: 'team', Value: 'core' }]);
  expect(pairs(await api.listParameterTags(studio.endpoint, name, studio.signal)), 'the tag').toEqual(
    pairs(await given.tags(name)),
  );

  await api.addParameterTag(studio.endpoint, name, { Key: 'team', Value: 'platform' }, studio.signal);
  expect(pairs(await api.listParameterTags(studio.endpoint, name, studio.signal)), 'one tag of the key, the new value').toEqual([
    { Key: 'team', Value: 'platform' },
  ]);
  expect(pairs(await given.tags(name)), 'directly too').toEqual([{ Key: 'team', Value: 'platform' }]);

  await api.removeParameterTag(studio.endpoint, name, 'team', studio.signal);
  expect(await api.listParameterTags(studio.endpoint, name, studio.signal), 'no tag').toEqual([]);
  expect(await given.tags(name), 'directly too').toEqual([]);
});

test('studio.ssm-request-resource-policy', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-policy');
  const api = await resourceApi(studio);
  const name = `${given.prefix}/shared`;
  await given.put(name, { Tier: 'Advanced' });
  const arn = (await given.described(name))?.ARN;
  if (arn === undefined) throw new EnvError(`a direct DescribeParameters gave no ARN for ${name}`);
  const account = arn.split(':')[4] ?? '';
  const document = (action: string) =>
    JSON.stringify({
      Version: '2012-10-17',
      Statement: [
        { Effect: 'Allow', Principal: { AWS: `arn:aws:iam::${account}:root` }, Action: [action], Resource: arn },
      ],
    });
  const shown = (policies: { PolicyId?: string; PolicyHash?: string; Policy?: string }[]) =>
    policies.map((policy) => ({ id: policy.PolicyId, hash: policy.PolicyHash, document: policy.Policy }));

  expect(await api.listResourcePolicies(studio.endpoint, arn, studio.signal), 'no policy').toEqual([]);

  await api.putResourcePolicy(studio.endpoint, arn, document('ssm:GetParameter'), undefined, studio.signal);
  const first = await api.listResourcePolicies(studio.endpoint, arn, studio.signal);
  expect(first.length, 'one policy').toBe(1);
  expect(shown(first), 'its id, hash and document, as the emulator reports them').toEqual(shown(await given.policies(arn)));
  const firstRevision = { PolicyId: first[0]?.PolicyId ?? '', PolicyHash: first[0]?.PolicyHash ?? '' };
  expect(firstRevision.PolicyId, 'the policy has an id').not.toBe('');
  expect(firstRevision.PolicyHash, 'the policy has a hash').not.toBe('');

  await api.putResourcePolicy(studio.endpoint, arn, document('ssm:GetParameters'), firstRevision, studio.signal);
  const second = await api.listResourcePolicies(studio.endpoint, arn, studio.signal);
  expect(second.length, 'still one policy').toBe(1);
  expect(second[0]?.PolicyId, 'the same id').toBe(firstRevision.PolicyId);
  expect(shown(second), 'as the emulator reports it').toEqual(shown(await given.policies(arn)));
  expect(second[0]?.Policy, 'the second document').not.toBe(first[0]?.Policy);
  expect(second[0]?.Policy, 'the second document names its action').toContain('ssm:GetParameters');

  await api.deleteResourcePolicy(
    studio.endpoint,
    arn,
    { PolicyId: second[0]?.PolicyId ?? '', PolicyHash: second[0]?.PolicyHash ?? '' },
    studio.signal,
  );
  expect(await api.listResourcePolicies(studio.endpoint, arn, studio.signal), 'no policy').toEqual([]);
  expect(await given.policies(arn), 'directly too').toEqual([]);
});
