import { InvalidParameterException } from '@aws-sdk/client-ecr';
import { expect, test } from './support/request-check';
import { sentBodies } from './support/sent-bodies';
import { REGION } from './services/ecr/ecr-direct';
import { basic, blob, scope, scanning, signing } from './services/ecr/registry-fixtures';
import { given, query } from './services/ecr/registry-requests';
import { refusal } from './services/ecr/template-requests';

const id = 'studio.ecr-request-registry-';
const exclusions = 'studio.ecr-request-exclusions-';

for (const shape of ['read', 'absent', 'put', 'replace', 'refusal', 'delete', 'gone']) {
  test(id + 'policy-' + shape, async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'registry-policy-api');
    const empty = ['absent', 'put', 'gone'].includes(shape);
    const before = empty ? undefined : await g.seedPolicy();
    if (empty) await g.noPolicy();
    if (shape === 'read' || shape === 'absent') {
      if (before !== undefined) expect(before).toContain('\n');
      expect(await check({}, () => api.readRegistryPolicy(endpoint, signal))).toEqual(
        empty ? { kind: 'none' } : { kind: 'set', registryId: g.registryId, policyText: before },
      );
    } else if (shape === 'delete' || shape === 'gone') {
      const expected = empty
        ? { kind: 'missing', failure: await refusal(g.ecr.deleteRegistryPolicy({})) }
        : { kind: 'deleted' };
      expect(await check({}, () => api.deleteRegistryPolicy(endpoint, signal))).toMatchObject(expected);
      await g.noPolicy();
    } else if (shape === 'refusal') {
      const policyText = '{"Statement":';
      const failure = await refusal(g.ecr.putRegistryPolicy({ policyText }));
      await check({ policyText }, () =>
        expect(api.putRegistryPolicy(endpoint, policyText, signal)).rejects.toMatchObject({ failure }),
      );
      expect(await g.saved(g.policy())).toBe(before);
    } else {
      const policyText = g.policy(shape === 'replace');
      await check({ policyText }, () => api.putRegistryPolicy(endpoint, policyText, signal));
      const text = await g.saved(policyText);
      expect(await check({}, () => api.readRegistryPolicy(endpoint, signal))).toEqual({
        kind: 'set',
        registryId: g.registryId,
        policyText: text,
      });
    }
  });
}

test(id + 'replication-regions', async ({ ctx }) => {
  const { g, api, endpoint, signal } = await given(ctx, 'registry-replication-api');
  const { Regions } = await g.ec2.describeRegions({ AllRegions: true });
  expect(Regions).toContainEqual(expect.objectContaining({ RegionName: REGION }));
  expect(Regions).toContainEqual(expect.objectContaining({ OptInStatus: 'not-opted-in' }));
  expect(
    await query(ctx, 'DescribeRegions', { AllRegions: 'true' }, () => api.listRoutingRegions(endpoint, signal)),
  ).toEqual(Regions!.map(({ RegionName: name, OptInStatus: optInStatus }) => ({ name, optInStatus })));
});

for (const shape of ['read', 'single', 'filtered', 'no-destinations', 'clear', 'refusal']) {
  test(id + 'replication-' + shape, async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'registry-replication-api');
    if (shape === 'read') await g.replicate([...g.mixed, { destinations: [] }]);
    else if (shape !== 'single') await g.replicate([{ destinations: [g.unlisted] }]);
    const { registryId, replicationConfiguration: before } = await g.ecr.describeRegistry({});
    if (shape === 'read') {
      expect(await check({}, () => api.readReplication(endpoint, signal))).toEqual({
        registryId,
        rules: before!.rules,
      });
      return;
    }
    if (shape === 'single') expect(before!.rules).toEqual([]);
    if (shape === 'filtered') {
      const regions = await g.ec2.describeRegions({ AllRegions: true });
      expect(regions.Regions!.map((r) => r.RegionName)).not.toContain(g.unlisted.region);
    }
    const rules =
      shape === 'clear'
        ? []
        : shape === 'filtered'
          ? g.mixed
          : [
              {
                destinations:
                  shape === 'no-destinations' ? [] : shape === 'refusal' ? [{ region: REGION, registryId }] : [g.other],
              },
            ];
    const input = { replicationConfiguration: { rules } };
    const write = () => api.putReplication(endpoint, input, signal);
    if (shape === 'refusal') {
      const failure = await refusal(g.ecr.putReplicationConfiguration(input));
      await check(input, () => expect(write()).rejects.toMatchObject({ failure }));
    } else await check(input, write);
    const after = await g.ecr.describeRegistry({});
    expect(after.registryId).toBe(registryId);
    expect(after.replicationConfiguration).toEqual(shape === 'refusal' ? before : input.replicationConfiguration);
  });
}

for (const shape of ['read', 'enhanced', 'basic', 'rules', 'clear', 'refusal']) {
  test(id + 'scanning-' + shape, async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'registry-scanning-api');
    const eligibleByType = { BASIC: [] as string[], ENHANCED: [] as string[] };
    if (shape === 'read' || shape === 'enhanced') {
      for (const scanType of ['BASIC', 'ENHANCED'] as const) {
        for (const scanFrequency of ['MANUAL', 'CONTINUOUS_SCAN', 'SCAN_ON_PUSH'] as const) {
          try {
            await g.ecr.putRegistryScanningConfiguration({
              scanType,
              rules: [{ scanFrequency, repositoryFilters: [{ filter: '*', filterType: 'WILDCARD' }] }],
            });
            eligibleByType[scanType].push(scanFrequency);
          } catch (error) {
            if (!(error instanceof InvalidParameterException)) throw error;
          }
        }
      }
    }
    await g.ecr.putRegistryScanningConfiguration(scanning(shape === 'read' ? 'BASIC' : 'ENHANCED', 'dev*'));
    const { registryId, scanningConfiguration: before } = await g.ecr.getRegistryScanningConfiguration({});
    if (shape === 'read' || shape === 'enhanced') {
      expect(await check({}, () => api.readScanning(endpoint, signal))).toEqual({
        registryId,
        scanningConfiguration: before,
      });
      for (const type of ['BASIC', 'ENHANCED'] as const) {
        const eligible = eligibleByType[type].sort();
        expect([...api.scanFrequencies(type)].sort()).toEqual(eligible);
        for (const { scanFrequency: f } of before!.rules!)
          expect(api.compatibleScanFrequency(type, f)).toBe(eligible.includes(f!) ? f : undefined);
      }
      return;
    }
    const input =
      shape === 'basic'
        ? scanning('BASIC')
        : shape === 'clear'
          ? { scanType: 'ENHANCED' as const, rules: [] }
          : shape === 'refusal'
            ? scanning('ENHANCED', 'UPPER')
            : scanning('ENHANCED', 'prod*', 'dev*', 'prod*');
    const write = () => api.putScanning(endpoint, input, signal);
    if (shape === 'refusal') {
      const failure = await refusal(g.ecr.putRegistryScanningConfiguration(input));
      await check(input, () => expect(write()).rejects.toMatchObject({ failure }));
    } else await check(input, write);
    const after = await g.ecr.getRegistryScanningConfiguration({});
    expect(after.registryId).toBe(registryId);
    expect(after.scanningConfiguration).toEqual(shape === 'refusal' ? before : input);
  });
}

for (const next of [false, true]) {
  test(id + 'signing-profiles' + (next ? '-next' : ''), async ({ ctx }) => {
    const { g, api, endpoint, signal } = await given(ctx, 'registry-signing-api');
    const canceled = await g.profile(0, true);
    for (let i = 1; i <= 26; i++) await g.profile(i);
    const first = await g.signer.listSigningProfiles({ maxResults: 25 });
    expect(first.nextToken).toBeTruthy();
    expect(first.profiles).toHaveLength(25);
    const token = next ? first.nextToken : undefined;
    const page = next ? await g.signer.listSigningProfiles({ maxResults: 25, nextToken: token }) : first;
    const items = page.profiles!.map(({ arn, profileName: name, platformId, platformDisplayName, status }) => ({
      arn,
      name,
      platformId,
      platformDisplayName,
      status,
    }));
    expect(items.length).toBeGreaterThan(0);
    expect(items.map((p) => p.arn)).not.toContain(canceled);
    const requests = sentBodies(ctx);
    expect(await api.listSigningProfiles(endpoint, token, signal)).toEqual({ items, next: page.nextToken });
    const paths = requests.filter((r) => r.path.split('?')[0]!.endsWith('/signing-profiles'));
    expect(paths).toHaveLength(1);
    expect([...new URLSearchParams(paths[0]!.path.split('?')[1])].sort()).toEqual(
      Object.entries({ maxResults: '25', ...(next ? { nextToken: token } : {}) }).sort(),
    );
  });
}

for (const shape of ['read', 'absent', 'empty', 'single', 'filtered', 'clear', 'refusal', 'delete', 'gone']) {
  test(id + 'signing-' + shape, async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'registry-signing-api');
    const arn = g.profileArn;
    const mixed = [signing(arn, 'dev*', 'prod*'), signing(arn)];
    const empty = ['absent', 'gone', 'single'].includes(shape);
    if (empty) await g.noSigning();
    else await g.sign(shape === 'read' ? mixed : ['empty', 'delete'].includes(shape) ? [] : [signing(arn)]);
    const direct = empty ? undefined : await g.ecr.getSigningConfiguration({});
    const before = direct?.signingConfiguration?.rules;
    if (shape === 'empty' || shape === 'delete') expect(before).toEqual([]);
    if (shape === 'read') expect(before).toEqual(mixed);
    if (['read', 'absent', 'empty'].includes(shape)) {
      expect(await check({}, () => api.readSigning(endpoint, signal))).toEqual(
        empty ? { kind: 'absent' } : { kind: 'present', registryId: direct!.registryId, rules: before },
      );
    } else if (shape === 'delete' || shape === 'gone') {
      const expected = empty
        ? { kind: 'missing', failure: await refusal(g.ecr.deleteSigningConfiguration({})) }
        : { kind: 'deleted' };
      expect(await check({}, () => api.deleteSigning(endpoint, signal))).toMatchObject(expected);
      await g.noSigning();
    } else {
      const rules =
        shape === 'clear'
          ? []
          : shape === 'single'
            ? [signing(await g.profile())]
            : shape === 'refusal'
              ? [signing(arn, 'PROD*')]
              : mixed;
      const input = { signingConfiguration: { rules } };
      const write = () => api.putSigning(endpoint, rules, signal);
      if (shape === 'refusal') {
        const failure = await refusal(g.ecr.putSigningConfiguration(input));
        await check(input, () => expect(write()).rejects.toMatchObject({ failure }));
      } else await check(input, write);
      const after = await g.ecr.getSigningConfiguration({});
      expect(after.registryId).toBe(g.registryId);
      expect(after.signingConfiguration?.rules).toEqual(shape === 'refusal' ? before : rules);
    }
  });
}

for (const [shape, name] of [
  ['basic', basic],
  ['scope', scope],
  ['scope-changed', scope],
  ['blob', blob],
] as const) {
  test(id + 'account-' + shape, async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'registry-account-api');
    if (shape === 'scope-changed') await g.ecr.putAccountSetting({ name: scope, value: 'V2' });
    if (shape === 'blob') await g.ecr.putAccountSetting({ name: blob, value: 'ENABLED' });
    const direct = await g.ecr.getAccountSetting({ name });
    expect(await check({ name }, () => api.readAccountSetting(endpoint, name, signal))).toEqual({
      name: direct.name,
      value: direct.value,
      ...(name === scope ? { canChangeToV2: shape === 'scope' } : {}),
    });
  });
}

for (const shape of ['upgrade', 'enable', 'disable']) {
  test(id + 'account-' + shape, async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'registry-account-api');
    if (shape === 'disable') await g.ecr.putAccountSetting({ name: blob, value: 'ENABLED' });
    const input =
      shape === 'upgrade'
        ? ({ name: scope, value: 'V2' } as const)
        : ({ name: blob, value: shape === 'enable' ? 'ENABLED' : 'DISABLED' } as const);
    const before = await g.accounts();
    const original = before.find((row) => row.name === input.name)!;
    expect(original.value).toBe(shape === 'upgrade' ? 'V1' : shape === 'enable' ? 'DISABLED' : 'ENABLED');
    await check(input, () => api.putAccountSetting(endpoint, input, signal));
    const expected = before.map((row) => (row.name === input.name ? input : row));
    expect(await g.accounts()).toEqual(expected);
    if (shape === 'upgrade') {
      await refusal(g.ecr.putAccountSetting({ name: scope, value: original.value }));
      expect(await g.accounts()).toEqual(expected);
    }
  });
}

for (const next of [false, true]) {
  test(exclusions + (next ? 'next' : 'first'), async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'exclusions-api');
    await g.exclusions(27);
    const first = await g.ecr.listPullTimeUpdateExclusions({ maxResults: 25 });
    expect(first.nextToken).toBeTruthy();
    expect(first.pullTimeUpdateExclusions).toHaveLength(25);
    const input = { maxResults: 25, ...(next ? { nextToken: first.nextToken } : {}) };
    const direct = next ? await g.ecr.listPullTimeUpdateExclusions(input) : first;
    expect(await check(input, () => api.listExclusions(endpoint, input.nextToken, signal))).toEqual({
      items: direct.pullTimeUpdateExclusions,
      next: direct.nextToken,
    });
  });
}

for (const kind of ['role', 'user'] as const) {
  for (const next of [false, true]) {
    test(exclusions + kind + 's' + (next ? '-next' : ''), async ({ ctx }) => {
      const { g, api, endpoint, signal } = await given(ctx, 'exclusions-choices');
      for (let i = 0; i < 52; i++) await g.principal(kind, i);
      const roles = kind === 'role';
      const first = roles ? await g.iam.listRoles({ MaxItems: 50 }) : await g.iam.listUsers({ MaxItems: 50 });
      expect(first.IsTruncated).toBe(true);
      expect(first.Marker).toBeTruthy();
      const marker = next ? first.Marker : undefined;
      const input = { MaxItems: 50, ...(marker ? { Marker: marker } : {}) };
      const page = roles ? await g.iam.listRoles(input) : await g.iam.listUsers(input);
      const items =
        'Roles' in page
          ? page.Roles!.map(({ Arn: arn, RoleName: name, Path: path, Description: description }) => ({
              kind,
              arn,
              name,
              path,
              description,
            }))
          : page.Users!.map(({ Arn: arn, UserName: name, Path: path }) => ({ kind, arn, name, path }));
      expect(items.length).toBeGreaterThan(0);
      if (next) expect(items.length).toBeLessThan(50);
      else expect(items).toHaveLength(50);
      expect(Boolean(page.IsTruncated)).toBe(!next);
      const token = next ? kind + 's:' + marker : roles ? undefined : 'users:';
      const directNext = page.IsTruncated ? kind + 's:' + page.Marker : roles ? 'users:' : undefined;
      expect(
        await query(ctx, roles ? 'ListRoles' : 'ListUsers', { ...input, MaxItems: '50' }, () =>
          api.exclusionPrincipals.read(endpoint, '', token, signal),
        ),
      ).toEqual({ items, next: directNext });
    });
  }
}

for (const shape of ['register-user', 'register-role', 'duplicate', 'remove', 'gone']) {
  test(exclusions + shape, async ({ ctx }) => {
    const { g, api, endpoint, signal, check } = await given(ctx, 'exclusions-api');
    if (shape === 'remove' || shape === 'gone') {
      const [principalArn, other] = await g.exclusions();
      const input = { principalArn: principalArn! };
      if (shape === 'gone') await g.ecr.deregisterPullTimeUpdateExclusion(input);
      const expected =
        shape === 'gone'
          ? { kind: 'not-found', failure: await refusal(g.ecr.deregisterPullTimeUpdateExclusion(input)) }
          : { kind: 'removed' };
      expect(await check(input, () => api.removeExclusion(endpoint, input.principalArn, signal))).toMatchObject(
        expected,
      );
      expect(await g.members()).toEqual([other]);
    } else {
      const principalArn = await g.principal(shape === 'register-role' ? 'role' : 'user');
      expect(await g.members()).toEqual([]);
      const write = () => api.registerExclusion(endpoint, principalArn, signal);
      if (shape === 'duplicate') {
        await g.register(principalArn);
        const failure = await refusal(g.register(principalArn));
        await check({ principalArn }, () => expect(write()).rejects.toMatchObject({ failure }));
      } else await check({ principalArn }, write);
      expect(await g.members()).toEqual([principalArn]);
    }
  });
}
