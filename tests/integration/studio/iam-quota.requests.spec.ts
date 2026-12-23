import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  attachedPoliciesDirect,
  DOC_A,
  DOC_B,
  iamAnswer,
  policyDefaultTextDirect,
  policyDirect,
  policyVersionsDirect,
  textAt,
} from './services/iam/iam';
import { failureOf, iamApi, policiesDirect, seeded, type StudioNamedPolicy } from './services/iam/iam-requests';
import { observeWrites, refusal } from './services/iam/quota';

test('studio.iam-request-attach-quota', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-aq');
  const api = await iamApi(studio);
  const role = `${prefix}-role`;
  await seed.role(role);
  const policy = async (name: string) => ({ name, arn: await seed.policy(name) });
  const full: StudioNamedPolicy[] = [];
  const attached = async () => (await attachedPoliciesDirect(ctx, port, role)).map((p) => p.arn).sort();
  const operation = 'AttachRolePolicy';
  for (let i = 0; i < 64; i++) {
    const next = await policy(`${prefix}-${i}`);
    const answer = await iamAnswer(ctx, port, operation, { RoleName: role, PolicyArn: next.arn });
    if (answer.ok) {
      full.push(next);
      continue;
    }
    const failure = refusal(operation, answer);
    const first = full[0];
    if (!first) throw new EnvError('No managed policy could be attached');
    const third = await policy(`${prefix}-last`);
    const original = full.map((p) => p.arn).sort();
    expect(await attached()).toEqual(original);
    const removed = await iamAnswer(ctx, port, 'DetachRolePolicy', { RoleName: role, PolicyArn: first.arn });
    if (!removed.ok) throw new EnvError(removed.message);

    const { result, writes } = await observeWrites(studio, operation, () =>
      api.attachRolePolicies(studio.endpoint, role, [first, next, third], studio.signal),
    );
    expect(writes.map((w) => [w.get('RoleName'), w.get('PolicyArn')])).toEqual([
      [role, first.arn],
      [role, next.arn],
    ]);
    expect(result.attached).toEqual([first]);
    expect(result.failed).toMatchObject({ policy: next, failure });
    expect(await attached()).toEqual(original);
    return;
  }
  throw new EnvError('No attachment quota reached within the fixture bound');
});

test('studio.iam-request-create-quota', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-cq');
  const api = await iamApi(studio);
  const operation = 'CreatePolicy';
  for (let size = 1024; size <= 65536; size *= 2) {
    const name = `${prefix}-${size}`;
    const document = JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::example/' + 'a'.repeat(size) }],
    });
    const answer = await iamAnswer(ctx, port, operation, { PolicyName: name, PolicyDocument: document });
    if (answer.ok) {
      const arn = textAt(answer.xml, 'CreatePolicyResponse', 'CreatePolicyResult', 'Policy', 'Arn');
      if (!arn) throw new EnvError('No ARN in direct CreatePolicy');
      seed.adoptPolicy(arn);
      continue;
    }
    const failure = refusal(operation, answer);
    const { result, writes } = await observeWrites(studio, operation, () =>
      failureOf(operation, api.createPolicy(studio.endpoint, { name, document }, studio.signal).then((arn) => {
        seed.adoptPolicy(arn);
      })),
    );
    expect(writes.map((w) => [w.get('PolicyName'), w.get('PolicyDocument')])).toEqual([[name, document]]);
    expect(result).toMatchObject(failure);
    expect((await policiesDirect(ctx, port, 'Local')).map((p) => p.name)).not.toContain(name);
    return;
  }
  throw new EnvError('No document size refusal within the fixture bound');
});

test('studio.iam-request-version-quota', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-vq');
  const api = await iamApi(studio);
  const arn = await seed.policy(`${prefix}-policy`, DOC_A);
  const operation = 'CreatePolicyVersion';
  const add = (document: string) =>
    iamAnswer(ctx, port, operation, { PolicyArn: arn, PolicyDocument: document, SetAsDefault: 'true' });
  const state = async () => ({
    versions: (await policyVersionsDirect(ctx, port, arn)).sort((a, b) => a.id.localeCompare(b.id)),
    defaultId: (await policyDirect(ctx, port, arn)).defaultVersionId,
    document: await policyDefaultTextDirect(ctx, port, arn),
  });
  for (let i = 0; i < 64; i++) {
    const answer = await add(DOC_A);
    if (answer.ok) continue;
    const capacity = refusal(operation, answer);
    const before = await state();
    expect(before.document).not.toBe(DOC_B);
    const failure = refusal(operation, await add(DOC_B));
    expect(failure.code).toBe(capacity.code);
    const { result, writes } = await observeWrites(studio, operation, () =>
      failureOf(operation, api.createPolicyVersion(studio.endpoint, arn, DOC_B, studio.signal)),
    );
    expect(writes.map((w) => [w.get('PolicyArn'), w.get('PolicyDocument'), w.get('SetAsDefault')])).toEqual([
      [arn, DOC_B, 'true'],
    ]);
    expect(result).toMatchObject(failure);
    expect(await state()).toEqual(before);
    return;
  }
  throw new EnvError('No version quota reached within the fixture bound');
});
