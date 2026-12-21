import { expect, ownEmulatorStudio, test } from './support/request-check';
import { given, tags } from './services/ses/direct';
import { reads, choices, creation, settings, sending, refusedLike } from './services/ses/requests';

test('studio.ses-request-identities', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.verified(g.address);
  const direct = await g.client.listEmailIdentities({ PageSize: 25 });
  const expected = direct.EmailIdentities?.find((row) => row.IdentityName === g.address);
  expect(expected).toBeDefined();
  const api = await reads(studio);
  const page = await api.listEmailIdentities(studio.endpoint, undefined, studio.signal);
  expect(page.items.find((row) => row.IdentityName === g.address)).toEqual(expected);
  expect(!!page.next).toBe(!!direct.NextToken);
});

test('studio.ses-request-identities-next', async ({ ctx, studio }) => {
  const g = given(ctx);
  for (let i = 0; i < 26; i++) await g.create(g.prefix + i + '.example');
  const api = await reads(studio);
  const first = await api.listEmailIdentities(studio.endpoint, undefined, studio.signal);
  const direct = await g.client.listEmailIdentities({ PageSize: 25 });
  expect(first.next).toBeTruthy();
  expect(direct.NextToken).toBeTruthy();
  const next = await api.listEmailIdentities(studio.endpoint, first.next, studio.signal);
  const expected = await g.client.listEmailIdentities({ PageSize: 25, NextToken: direct.NextToken });
  expect(next.items.map((row) => row.IdentityName)).toEqual(expected.EmailIdentities?.map((row) => row.IdentityName));
  expect(next.items.length).toBeGreaterThan(0);
  expect(!!next.next).toBe(!!expected.NextToken);
});

test('studio.ses-request-address', async ({ ctx, studio }) => {
  const g = given(ctx);
  const held = await g.verified(g.address);
  const api = await reads(studio);
  const result = await api.getEmailIdentity(studio.endpoint, g.address, studio.signal);
  if (!result.found) throw new Error('Missing verified address');
  const identity = result.identity;
  expect(api.senderKind(identity.IdentityType)).toBe('fixed-address');
  expect(identity.IdentityType).toBe(held.IdentityType);
  expect(identity.VerificationStatus).toBe(held.VerificationStatus);
  expect(identity.VerifiedForSendingStatus).toBe(held.VerifiedForSendingStatus);
  expect(identity.FeedbackForwardingStatus).toBe(held.FeedbackForwardingStatus);
  // A verification sweep can advance the last check between the two reads.
  const verification = (info: typeof held.VerificationInfo) =>
    info && { ...info, LastCheckedTimestamp: info.LastCheckedTimestamp !== undefined };
  expect(verification(identity.VerificationInfo)).toEqual(verification(held.VerificationInfo));
  expect(identity.DkimAttributes).toEqual(held.DkimAttributes);
});

test('studio.ses-request-domain', async ({ ctx, studio }) => {
  const g = given(ctx);
  const name = g.prefix + ' 한 글.example';
  await g.makeSet();
  await g.create(name, {
    Tags: tags,
    ConfigurationSetName: g.set,
    DkimSigningAttributes: { NextSigningKeyLength: 'RSA_2048_BIT' },
  });
  const held = await g.get(name);
  const api = await reads(studio);
  const result = await api.getEmailIdentity(studio.endpoint, name, studio.signal);
  if (!result.found) throw new Error('Missing domain');
  const identity = result.identity;
  expect(api.senderKind(identity.IdentityType)).toBe('local-part');
  expect(identity.IdentityType).toBe(held.IdentityType);
  expect(identity.Tags).toEqual(held.Tags);
  expect(identity.ConfigurationSetName).toBe(held.ConfigurationSetName);
  expect(identity.DkimAttributes).toEqual(held.DkimAttributes);
});

test('studio.ses-request-mail-from', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.client.putEmailIdentityMailFromAttributes({
    EmailIdentity: g.domain,
    MailFromDomain: 'mail.' + g.domain,
    BehaviorOnMxFailure: 'REJECT_MESSAGE',
  });
  const held = await g.get(g.domain);
  expect(held.MailFromAttributes?.MailFromDomain).toBe('mail.' + g.domain);
  const api = await reads(studio);
  const result = await api.getEmailIdentity(studio.endpoint, g.domain, studio.signal);
  if (!result.found) throw new Error('Missing MAIL FROM domain');
  expect(result.identity.MailFromAttributes).toEqual(held.MailFromAttributes);
});

test('studio.ses-request-missing', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await reads(studio);
  expect(await api.getEmailIdentity(studio.endpoint, g.domain, studio.signal)).toEqual({ found: false });
  await g.absent(g.domain);
});

test('studio.ses-request-sets', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.makeSet();
  await g.makeSet(g.set + '2');
  const api = await choices(studio);
  const page = await api.listConfigurationSets(studio.endpoint, undefined, studio.signal);
  const direct = await g.client.listConfigurationSets({ PageSize: 25 });
  expect(page.items).toEqual(direct.ConfigurationSets);
  expect(page.items).toEqual(expect.arrayContaining([g.set, g.set + '2']));
  expect(!!page.next).toBe(!!direct.NextToken);
});

test('studio.ses-request-sets-next', async ({ ctx, studio }) => {
  const g = given(ctx);
  for (let i = 0; i < 26; i++) await g.makeSet(g.set + i);
  const api = await choices(studio);
  const first = await api.listConfigurationSets(studio.endpoint, undefined, studio.signal);
  const direct = await g.client.listConfigurationSets({ PageSize: 25 });
  expect(first.next).toBeTruthy();
  expect(direct.NextToken).toBeTruthy();
  const next = await api.listConfigurationSets(studio.endpoint, first.next, studio.signal);
  const expected = await g.client.listConfigurationSets({ PageSize: 25, NextToken: direct.NextToken });
  expect(next.items).toEqual(expected.ConfigurationSets);
  expect(next.items.length).toBeGreaterThan(0);
  expect(!!next.next).toBe(!!expected.NextToken);
});

function createCase(
  kind: 'address' | 'domain',
  withTags: boolean,
  withSet: boolean,
  length?: 'RSA_1024_BIT' | 'RSA_2048_BIT',
) {
  return async ({
    ctx,
    studio,
  }: {
    ctx: import('./support/check').Ctx;
    studio: import('./support/request-check').StudioCode;
  }) => {
    const g = given(ctx);
    const name = g[kind];
    if (withSet) await g.makeSet();
    const api = await creation(studio);
    const created = await api.createEmailIdentity(
      studio.endpoint,
      {
        EmailIdentity: g.track(name),
        ...(withTags ? { Tags: tags } : {}),
        ...(withSet ? { ConfigurationSetName: g.set } : {}),
        ...(length ? { DkimSigningAttributes: { NextSigningKeyLength: length } } : {}),
      },
      studio.signal,
    );
    const held = await g.get(name);
    expect(held.IdentityType).toBe(kind === 'address' ? 'EMAIL_ADDRESS' : 'DOMAIN');
    expect(created.IdentityType).toBe(held.IdentityType);
    expect(held.Tags ?? []).toEqual(withTags ? tags : []);
    expect(held.ConfigurationSetName).toBe(withSet ? g.set : undefined);
    if (length) expect(held.DkimAttributes?.NextSigningKeyLength).toBe(length);
  };
}
test('studio.ses-request-create-address', createCase('address', false, false));
test('studio.ses-request-create-address-tags', createCase('address', true, false));
test('studio.ses-request-create-address-set', createCase('address', false, true));
test('studio.ses-request-create-address-tags-set', createCase('address', true, true));
test('studio.ses-request-create-domain', createCase('domain', false, false));
test('studio.ses-request-create-domain-tags', createCase('domain', true, false));
test('studio.ses-request-create-domain-set', createCase('domain', false, true));
test('studio.ses-request-create-domain-tags-set', createCase('domain', true, true));
test('studio.ses-request-create-domain-1024', createCase('domain', false, false, 'RSA_1024_BIT'));
test('studio.ses-request-create-domain-1024-tags', createCase('domain', true, false, 'RSA_1024_BIT'));
test('studio.ses-request-create-domain-1024-set', createCase('domain', false, true, 'RSA_1024_BIT'));
test('studio.ses-request-create-domain-1024-tags-set', createCase('domain', true, true, 'RSA_1024_BIT'));
test('studio.ses-request-create-domain-2048', createCase('domain', false, false, 'RSA_2048_BIT'));
test('studio.ses-request-create-domain-2048-tags', createCase('domain', true, false, 'RSA_2048_BIT'));
test('studio.ses-request-create-domain-2048-set', createCase('domain', false, true, 'RSA_2048_BIT'));
test('studio.ses-request-create-domain-2048-tags-set', createCase('domain', true, true, 'RSA_2048_BIT'));

test('studio.ses-request-duplicate', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create(g.domain, { Tags: tags });
  const api = await creation(studio);
  const input = { EmailIdentity: g.domain };
  await refusedLike(g.client.createEmailIdentity(input), () =>
    api.createEmailIdentity(studio.endpoint, input, studio.signal),
  );
  expect((await g.get(g.domain)).Tags).toEqual(tags);
});

test('studio.ses-request-feedback', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.client.putEmailIdentityFeedbackAttributes({ EmailIdentity: g.domain, EmailForwardingEnabled: true });
  expect((await g.get(g.domain)).FeedbackForwardingStatus).toBe(true);
  const api = await settings(studio);
  await api.putEmailIdentityFeedbackAttributes(studio.endpoint, g.domain, false, studio.signal);
  expect((await g.get(g.domain)).FeedbackForwardingStatus).toBe(false);
});

test('studio.ses-request-enable-feedback', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.client.putEmailIdentityFeedbackAttributes({ EmailIdentity: g.domain, EmailForwardingEnabled: false });
  expect((await g.get(g.domain)).FeedbackForwardingStatus).toBe(false);
  const api = await settings(studio);
  await api.putEmailIdentityFeedbackAttributes(studio.endpoint, g.domain, true, studio.signal);
  expect((await g.get(g.domain)).FeedbackForwardingStatus).toBe(true);
});

test('studio.ses-request-feedback-gone', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.remove(g.domain);
  const api = await settings(studio);
  await refusedLike(
    g.client.putEmailIdentityFeedbackAttributes({ EmailIdentity: g.domain, EmailForwardingEnabled: true }),
    () => api.putEmailIdentityFeedbackAttributes(studio.endpoint, g.domain, true, studio.signal),
  );
  await g.absent(g.domain);
});

test('studio.ses-request-signing', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.client.putEmailIdentityDkimAttributes({ EmailIdentity: g.domain, SigningEnabled: true });
  const dkim = (await g.get(g.domain)).DkimAttributes;
  expect(dkim?.SigningEnabled).toBe(true);
  expect(dkim?.Tokens?.length).toBeGreaterThan(0);
  const api = await settings(studio);
  await api.putEmailIdentityDkimAttributes(studio.endpoint, g.domain, false, studio.signal);
  expect((await g.get(g.domain)).DkimAttributes).toMatchObject({ SigningEnabled: false, Tokens: dkim?.Tokens });
});

test('studio.ses-request-enable-signing', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.client.putEmailIdentityDkimAttributes({ EmailIdentity: g.domain, SigningEnabled: false });
  expect((await g.get(g.domain)).DkimAttributes?.SigningEnabled).toBe(false);
  const api = await settings(studio);
  await api.putEmailIdentityDkimAttributes(studio.endpoint, g.domain, true, studio.signal);
  expect((await g.get(g.domain)).DkimAttributes?.SigningEnabled).toBe(true);
});

test('studio.ses-request-signing-gone', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.remove(g.domain);
  const api = await settings(studio);
  await refusedLike(g.client.putEmailIdentityDkimAttributes({ EmailIdentity: g.domain, SigningEnabled: true }), () =>
    api.putEmailIdentityDkimAttributes(studio.endpoint, g.domain, true, studio.signal),
  );
  await g.absent(g.domain);
});

test('studio.ses-request-set-default', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.makeSet();
  await g.create();
  expect((await g.get(g.domain)).ConfigurationSetName).toBeUndefined();
  const api = await settings(studio);
  await api.putEmailIdentityConfigurationSetAttributes(studio.endpoint, g.domain, g.set, studio.signal);
  expect((await g.get(g.domain)).ConfigurationSetName).toBe(g.set);
});

test('studio.ses-request-clear-default', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.makeSet();
  await g.create(g.domain, { ConfigurationSetName: g.set });
  expect((await g.get(g.domain)).ConfigurationSetName).toBe(g.set);
  const api = await settings(studio);
  await api.putEmailIdentityConfigurationSetAttributes(studio.endpoint, g.domain, undefined, studio.signal);
  expect((await g.get(g.domain)).ConfigurationSetName).toBeUndefined();
});

test('studio.ses-request-set-gone', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.makeSet();
  await g.create();
  await g.client.deleteConfigurationSet({ ConfigurationSetName: g.set });
  g.removed.add(g.set);
  const api = await settings(studio);
  await refusedLike(
    g.client.putEmailIdentityConfigurationSetAttributes({ EmailIdentity: g.domain, ConfigurationSetName: g.set }),
    () => api.putEmailIdentityConfigurationSetAttributes(studio.endpoint, g.domain, g.set, studio.signal),
  );
  expect((await g.get(g.domain)).ConfigurationSetName).toBeUndefined();
});

test('studio.ses-request-delete-address', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create(g.address);
  const api = await settings(studio);
  await api.deleteEmailIdentity(studio.endpoint, g.address, studio.signal);
  await g.absent(g.address);
});

test('studio.ses-request-delete-domain', async ({ ctx, studio }) => {
  const g = given(ctx);
  const child = g.prefix + '@' + g.domain;
  await g.create();
  await g.create(child);
  const before = await g.get(child);
  const api = await settings(studio);
  await api.deleteEmailIdentity(studio.endpoint, g.domain, studio.signal);
  await g.absent(g.domain);
  expect((await g.get(child)).IdentityType).toBe(before.IdentityType);
});

test('studio.ses-request-delete-gone', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  await g.remove(g.domain);
  const api = await settings(studio);
  await refusedLike(g.remove(g.domain), () => api.deleteEmailIdentity(studio.endpoint, g.domain, studio.signal));
  await g.absent(g.domain);
});

function sendCase(kind: 'address' | 'domain' | 'refused') {
  return async ({ ctx }: { ctx: import('./support/check').Ctx }) => {
    const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
    const g = given(ctx, emulatorPort);
    const sender = kind === 'domain' ? g.domain : g.address;
    const recipient = g.prefix + '-to@recipient.example';
    await g.verified(sender);
    if (kind !== 'refused') await g.verified(recipient);
    const api = await sending(studio);
    const input = {
      FromEmailAddress: kind === 'domain' ? 'sender@' + sender : sender,
      Destination: { ToAddresses: [recipient] },
      Content: { Simple: { Subject: { Data: g.prefix }, Body: { Text: { Data: 'First line\nSecond line' } } } },
    };
    const activity = async () => {
      const count = (await g.client.getAccount({})).SendQuota?.SentLast24Hours;
      if (count === undefined) throw new Error('No sending activity returned');
      return count;
    };
    const before = await activity();
    const send = () => api.sendEmail(studio.endpoint, input, studio.signal);
    if (kind === 'refused') {
      await refusedLike(g.client.sendEmail(input), send);
      const after = await activity();
      expect(after === before, 'A refusal leaves the send count unchanged').toBe(true);
    } else {
      expect((await send()).MessageId).toBeTruthy();
      expect(await activity()).toBeGreaterThan(before);
    }
  };
}
test('studio.ses-request-send-address', sendCase('address'));
test('studio.ses-request-send-domain', sendCase('domain'));
test('studio.ses-request-send-refused', sendCase('refused'));
