import { test, expect, ownEmulatorStudio } from './support/request-check';
import { setup, detail, refusal, pages } from './services/eks/requests';

for (const kind of ['register', 'register-tags', 'register-refused']) {
  test('studio.eks-request-' + kind, async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const { input, remove } = await w.registration();
    if (kind === 'register-refused') {
      await remove();
      await refusal(w.call('registerCluster', input), 'RegisterCluster');
      expect(Boolean(await w.read())).toBe(false);
      return;
    }
    const tags = { origin: w.name, blank: '' };
    const receipt = await w.call('registerCluster', kind === 'register' ? input : { ...input, tags });
    expect(receipt.name).toBe(w.name);
    expect(Boolean(receipt.activationId && receipt.activationCode && receipt.activationExpiry)).toBe(true);
    const c = await detail(w, (await w.read())!);
    expect(Boolean(c.connectorConfig.activationId === receipt.activationId)).toBe(true);
    expect(c.connectorConfig.activationExpiry).toEqual(receipt.activationExpiry);
    expect(c.connectorConfig.roleArn).toBe(input.connectorConfig.roleArn);
    expect(c.connectorConfig.provider).toBe(input.connectorConfig.provider);
    if (kind === 'register-tags') expect(c.tags).toEqual(tags);
  });
}
test('studio.eks-request-deregister', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.register({ source: w.name });
  await w.call('deregisterCluster', w.name);
  await w.gone();
});
test('studio.eks-request-delete', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.seed((await w.base()).input);
  await w.call('deleteCluster', w.name);
  await w.gone();
  const names = await pages(async (nextToken) => {
    const page = await w.eks.listClusters({ include: ['all'], nextToken });
    return { items: page.clusters, next: page.nextToken };
  });
  expect(names).not.toContain(w.name);
});
test('studio.eks-request-protected', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  const c = await w.seed({ ...(await w.base()).input, deletionProtection: true });
  await refusal(w.call('deleteCluster', w.name), 'DeleteCluster');
  const after = await w.active();
  expect(after.arn).toBe(c.arn);
  expect(after.deletionProtection).toBe(true);
});

for (const kind of ['tags', 'connector-tags', 'put', 'remove', 'connector-put', 'connector-remove']) {
  test('studio.eks-request-' + kind, async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const connector = kind.startsWith('connector-');
    const tags: Record<string, string> = { origin: w.name, blank: '', keep: 'yes' };
    if (!connector && kind !== 'remove') tags['aws:local'] = 'old';
    const c = connector ? await w.register(tags) : await w.seed({ ...(await w.base()).input, tags });
    const resourceArn = c.arn!;
    const read = async () => (await w.eks.listTagsForResource({ resourceArn })).tags;
    expect(await read()).toEqual(tags);
    if (kind.endsWith('tags')) {
      expect(await w.call('listTagsForResource', resourceArn)).toEqual(tags);
      return;
    }
    const expected = { ...tags };
    if (kind.endsWith('put')) {
      const additions = connector ? { new: 'added' } : { new: 'added', origin: 'changed', 'aws:local': 'changed' };
      await w.call('tagResource', resourceArn, additions);
      Object.assign(expected, additions);
    } else {
      const remove = connector ? ['origin'] : ['origin', 'blank'];
      await w.call('untagResource', resourceArn, remove);
      for (const key of remove) delete expected[key];
    }
    expect(await read()).toEqual(expected);
  });
}

for (const existing of [false, true]) {
  test(existing ? 'studio.eks-request-encrypted' : 'studio.eks-request-encrypt', async ({ ctx }) => {
    const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
    const w = await setup(ctx, studio, emulatorPort);
    await w.seed((await w.base()).input);
    const keyArn = (await w.key()).Arn!;
    const encryptionConfig = [{ resources: ['secrets'], provider: { keyArn } }];
    if (existing) {
      const { update } = await w.eks.associateEncryptionConfig({ clusterName: w.name, encryptionConfig });
      await w.success(update!.id!);
      await w.active();
      await refusal(w.call('associateEncryptionConfig', w.name, (await w.key()).Arn), 'AssociateEncryptionConfig');
    } else {
      const accepted = await w.call('associateEncryptionConfig', w.name, keyArn);
      expect((await w.success(accepted.id)).type).toBe(accepted.type);
    }
    const stored = await w.active();
    expect(stored.encryptionConfig).toEqual(encryptionConfig);
    const { showsAssociationResult } = await w.load('labels/models');
    expect(showsAssociationResult(await detail(w, stored))).toBe(true);
  });
}
