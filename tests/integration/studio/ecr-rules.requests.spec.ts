import { ECRServiceException } from '@aws-sdk/client-ecr';
import { expect, test } from './support/request-check';
import { DOCKER, ECR_HOST, ELIGIBLE, rules, UPSTREAM } from './services/ecr/rule-fixtures';
import { choicesApi, rulesApi } from './services/ecr/rule-requests';

for (const next of [false, true]) {
  test(next ? 'studio.ecr-request-rules-next' : 'studio.ecr-request-rules-list', async ({ ctx, studio }) => {
    const g = rules(ctx);
    for (let i = 0; i < 26; i++) await g.make(`${g.prefix}-${i}`);
    const first = await g.ecr.describePullThroughCacheRules({ maxResults: 25 });
    expect(first.nextToken).toBeTruthy();
    const token = next ? first.nextToken : undefined;
    const direct = next ? await g.ecr.describePullThroughCacheRules({ maxResults: 25, nextToken: token }) : first;
    const api = await rulesApi(studio);
    expect(await api.listRules(studio.endpoint, token, studio.signal)).toEqual({
      items: direct.pullThroughCacheRules,
      next: direct.nextToken,
    });
  });
}

for (const state of ['authenticated', 'anonymous', 'cleared'] as const) {
  test('studio.ecr-request-rule-read' + (state === 'authenticated' ? '' : '-' + state), async ({ ctx, studio }) => {
    const g = rules(ctx);
    const key = g.prefix + '/';
    if (state === 'anonymous') await g.make(key, 'public.ecr.aws');
    if (state === 'authenticated') await g.make(key, ECR_HOST, await g.references());
    if (state === 'cleared') {
      await g.make(key, ECR_HOST, { customRoleArn: await g.role() });
      await g.ecr.updatePullThroughCacheRule({ ecrRepositoryPrefix: key, customRoleArn: '' });
    }
    const direct = await g.read(key);
    if (state === 'anonymous') {
      expect(direct.customRoleArn).toBeUndefined();
      expect(direct.credentialArn).toBeUndefined();
    }
    if (state === 'cleared') expect(direct.customRoleArn).toBe('');
    const api = await rulesApi(studio);
    expect(await api.readRule(studio.endpoint, key, studio.signal)).toEqual({ kind: 'found', rule: direct });
  });
}

// Every subset of the four independent optional create members.
for (const shape of [
  'minimal',
  'role',
  'secret',
  'secret-role',
  'prefix',
  'prefix-role',
  'prefix-secret',
  'prefix-secret-role',
  'type',
  'type-role',
  'type-secret',
  'type-secret-role',
  'type-prefix',
  'type-prefix-role',
  'type-prefix-secret',
  'type-prefix-secret-role',
]) {
  test('studio.ecr-request-rule-create-' + shape, async ({ ctx, studio }) => {
    const g = rules(ctx);
    const api = await rulesApi(studio);
    expect(await g.lookup(g.prefix)).toBeUndefined();
    const role = shape.includes('role');
    const settings = {
      ecrRepositoryPrefix: g.own(g.prefix),
      upstreamRegistryUrl: role ? ECR_HOST : 'quay.io',
      ...(shape.includes('prefix') ? { upstreamRepositoryPrefix: UPSTREAM } : {}),
      ...(shape.includes('secret') ? { credentialArn: await g.secret() } : {}),
      ...(role ? { customRoleArn: await g.role() } : {}),
    };
    const input = {
      ...settings,
      ...(shape.includes('type') ? { upstreamRegistry: role ? ('ecr' as const) : ('quay' as const) } : {}),
    };
    const created = await api.createRule(studio.endpoint, input, studio.signal);
    expect(created.ecrRepositoryPrefix).toBe(g.prefix);
    const stored = await g.read(g.prefix);
    if (input.upstreamRegistry) {
      const controlPrefix = `${g.prefix}-control`;
      expect(await g.lookup(controlPrefix)).toBeUndefined();
      const control = await g.ecr.createPullThroughCacheRule({ ...input, ecrRepositoryPrefix: g.own(controlPrefix) });
      expect(created.upstreamRegistry).toBe(control.upstreamRegistry);
      const storedControl = await g.read(controlPrefix);
      expect(stored.upstreamRegistry).toBe(storedControl.upstreamRegistry);
    } else {
      expect(created.upstreamRegistry).toBe(input.upstreamRegistry);
    }
    const { ecrRepositoryPrefix, upstreamRegistryUrl, upstreamRepositoryPrefix, credentialArn, customRoleArn } = stored;
    expect({
      ecrRepositoryPrefix,
      upstreamRegistryUrl,
      upstreamRepositoryPrefix,
      credentialArn,
      customRoleArn,
    }).toEqual(settings);
  });
}

for (const shape of ['credential', 'role', 'both', 'clear', 'replace-clear']) {
  test('studio.ecr-request-rule-update-' + shape, async ({ ctx, studio }) => {
    const g = rules(ctx);
    const api = await rulesApi(studio);
    const before = await g.make(g.prefix, ECR_HOST, {
      upstreamRepositoryPrefix: UPSTREAM,
      ...(shape === 'role' ? {} : { customRoleArn: await g.role() }),
      ...(['role', 'both', 'replace-clear'].includes(shape) ? { credentialArn: await g.secret() } : {}),
    });
    const change = {
      ecrRepositoryPrefix: g.prefix,
      ...(['credential', 'both', 'replace-clear'].includes(shape) ? { credentialArn: await g.secret() } : {}),
      ...(shape === 'credential' ? {} : { customRoleArn: shape.includes('clear') ? '' : await g.role() }),
    };
    expect(await api.updateRule(studio.endpoint, change, studio.signal)).toEqual({ kind: 'updated' });
    const after = await g.read(g.prefix);
    expect({ ...after, updatedAt: undefined }).toEqual({ ...before, ...change, updatedAt: undefined });
  });
}

for (const operation of ['read', 'update', 'validate', 'delete'] as const) {
  test(`studio.ecr-request-rule-${operation}-missing`, async ({ ctx, studio }) => {
    const g = rules(ctx);
    const api = await rulesApi(studio);
    await g.make(g.prefix);
    await g.ecr.deletePullThroughCacheRule({ ecrRepositoryPrefix: g.prefix });
    const result =
      operation === 'update'
        ? await api.updateRule(
            studio.endpoint,
            { ecrRepositoryPrefix: g.prefix, customRoleArn: await g.role() },
            studio.signal,
          )
        : await api[`${operation}Rule` as const](studio.endpoint, g.prefix, studio.signal);
    expect(result).toEqual({ kind: 'not-found' });
    expect(await g.lookup(g.prefix)).toBeUndefined();
  });
}

async function refusal(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    if (!(error instanceof ECRServiceException)) throw error;
    return { code: error.name, message: error.message };
  }
  throw new Error('Expected direct refusal');
}

for (const reason of ['duplicate', 'auth-required']) {
  test('studio.ecr-request-rule-create-' + reason, async ({ ctx, studio }) => {
    const g = rules(ctx);
    const api = await rulesApi(studio);
    const duplicate = reason === 'duplicate';
    const before = duplicate ? await g.make(g.prefix) : undefined;
    if (!duplicate) expect(await g.lookup(g.prefix)).toBeUndefined();
    const input = { ecrRepositoryPrefix: g.own(g.prefix), upstreamRegistryUrl: duplicate ? 'quay.io' : DOCKER };
    const failure = await refusal(g.ecr.createPullThroughCacheRule(input));
    await expect(api.createRule(studio.endpoint, input, studio.signal)).rejects.toMatchObject({ failure });
    expect(await g.lookup(g.prefix)).toEqual(before);
  });
}

test('studio.ecr-request-rule-update-secret-gone', async ({ ctx, studio }) => {
  const g = rules(ctx);
  const api = await rulesApi(studio);
  const credentialArn = await g.secret();
  const before = await g.make(g.prefix, 'quay.io', { credentialArn });
  const input = {
    ecrRepositoryPrefix: g.prefix,
    credentialArn: credentialArn.replace(g.prefix, g.prefix + '-missing'),
  };
  const failure = await refusal(g.ecr.updatePullThroughCacheRule(input));
  expect(await api.updateRule(studio.endpoint, input, studio.signal)).toMatchObject({
    kind: 'credential-not-found',
    failure,
  });
  expect(await g.read(g.prefix)).toEqual(before);
});

for (const verdict of ['valid', 'invalid']) {
  test('studio.ecr-request-rule-validate-' + verdict, async ({ ctx, studio }) => {
    const g = rules(ctx);
    const api = await rulesApi(studio);
    if (verdict === 'valid') await g.make(g.prefix, 'public.ecr.aws');
    else await g.make(g.prefix, DOCKER, { credentialArn: (await g.secret()).replace(g.prefix, g.prefix + '-missing') });
    const direct = await g.ecr.validatePullThroughCacheRule({ ecrRepositoryPrefix: g.prefix });
    expect(direct.isValid).toBe(verdict === 'valid');
    const result = await api.validateRule(studio.endpoint, g.prefix, studio.signal);
    if (direct.isValid) expect(result).toEqual({ kind: 'valid' });
    else {
      const { failureCode, failureReason } = JSON.parse(direct.failure!);
      expect(failureCode).toBeTruthy();
      expect(failureReason).toBeTruthy();
      expect(result).toEqual({ kind: 'invalid', failureCode, failureReason });
    }
  });
}

test('studio.ecr-request-rule-delete', async ({ ctx, studio }) => {
  const g = rules(ctx);
  const api = await rulesApi(studio);
  const key = g.prefix + '/';
  await g.make(key);
  expect(await api.deleteRule(studio.endpoint, key, studio.signal)).toEqual({ kind: 'deleted' });
  expect(await g.lookup(key)).toBeUndefined();
});

for (const next of [false, true]) {
  test('studio.ecr-request-rule-secrets' + (next ? '-next' : ''), async ({ ctx, studio }) => {
    const g = rules(ctx);
    const api = await choicesApi(studio);
    await g.secret('');
    for (let i = 0; i < 51; i++) await g.secret();
    const input = { MaxResults: 50, Filters: [{ Key: 'name' as const, Values: [ELIGIBLE] }] };
    const first = await g.secrets.listSecrets(input);
    expect(first.NextToken).toBeTruthy();
    const token = next ? first.NextToken : undefined;
    const direct = next ? await g.secrets.listSecrets({ ...input, NextToken: token }) : first;
    expect(await api.readRuleSecretPage(studio.endpoint, token, studio.signal)).toEqual({
      items: direct.SecretList?.map(({ Name, ARN }) => ({ name: Name, arn: ARN })),
      next: direct.NextToken,
    });
  });
}
