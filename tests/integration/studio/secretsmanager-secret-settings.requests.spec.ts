// Request checks of what a secret's page reads and changes beside its value (issue 731, test-criteria.md, "Request
// scenarios of Secrets Manager", the file of `versions-policy-api.ts`, `rotation-replication-api.ts` and
// `region-choices.ts`; readings M3, M4, M10, M11, M12). A code a line compares is read from the emulator's answer to
// the same request asked directly; a stage of a version is compared with what the emulator reports, never written.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  codeOf,
  examplePolicyModule,
  refused,
  regionSource,
  rotationReplicationApi,
  secretsApi,
  seeded,
  versionsPolicyApi,
} from './services/secretsmanager/secretsmanager-requests';

/** The versions the page asks for (`queries.ts`). */
const VERSIONS_PAGE = 50;

/** A stage of the check's own. */
const LABEL = 'CHECKED';

const stages = (versions: { VersionId?: string; VersionStages?: string[] }[]) =>
  versions
    .map((version) => ({ id: version.VersionId, stages: [...(version.VersionStages ?? [])].sort() }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

const asJson = (document: string | undefined): unknown => (document === undefined ? undefined : JSON.parse(document));

test('studio.secretsmanager-request-versions', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-versions');
  const api = await secretsApi(studio);
  const policy = await versionsPolicyApi(studio);
  const name = await given.secret(`${given.prefix}/versioned`, { SecretString: 'value 0' });
  const put: string[] = [];
  for (let n = 1; n <= 3; n++) {
    const { VersionId } = await given.sm.putSecretValue({ SecretId: name, SecretString: `value ${String(n)}` });
    if (!VersionId) throw new EnvError('a direct PutSecretValue gave no version id');
    put.push(VersionId);
  }

  const listed = await policy.listSecretVersionIds(
    studio.endpoint,
    { SecretId: name, IncludeDeprecated: true, MaxResults: VERSIONS_PAGE },
    studio.signal,
  );
  const direct = await given.versions(name, VERSIONS_PAGE);
  expect(direct.length, 'the emulator reports the versions').toBeGreaterThanOrEqual(3);
  expect(stages(listed.Versions ?? []), 'the version ids and their stages, as the emulator reports them').toEqual(
    stages(direct),
  );

  const beforeLast = put[1]!;
  expect(
    (await api.getSecretValue(studio.endpoint, { SecretId: name, VersionId: beforeLast }, studio.signal)).SecretString,
    'the value put before the last',
  ).toBe('value 2');
});

test('studio.secretsmanager-request-version-stages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-stages');
  const policy = await versionsPolicyApi(studio);
  const name = await given.secret(`${given.prefix}/staged`, { SecretString: 'older' });
  const older = (await given.value(name)).VersionId;
  const newer = (await given.sm.putSecretValue({ SecretId: name, SecretString: 'newer' })).VersionId;
  if (!older || !newer) throw new EnvError('the emulator gave no version id');
  const atFirst = stages(await given.versions(name));
  const stagesOf = async (id: string) =>
    stages(await given.versions(name)).find((version) => version.id === id)?.stages ?? [];
  const move = (input: { MoveToVersionId?: string; RemoveFromVersionId?: string }) =>
    policy.updateSecretVersionStage(studio.endpoint, { SecretId: name, VersionStage: LABEL, ...input }, studio.signal);

  await move({ MoveToVersionId: older });
  expect(await stagesOf(older), 'the label is on the older version').toContain(LABEL);
  expect(await stagesOf(newer), 'and not on the newer').not.toContain(LABEL);

  await move({ MoveToVersionId: newer, RemoveFromVersionId: older });
  expect(await stagesOf(newer), 'the label is on the newer version').toContain(LABEL);
  expect(await stagesOf(older), 'and no longer on the older').not.toContain(LABEL);

  await move({ RemoveFromVersionId: newer });
  expect(stages(await given.versions(name)), 'on neither; the stages are as they were at first').toEqual(atFirst);
});

test('studio.secretsmanager-request-resource-policy', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-policy');
  const api = await secretsApi(studio);
  const policy = await versionsPolicyApi(studio);
  const example = await examplePolicyModule(studio);
  const name = await given.secret(`${given.prefix}/shared`);

  expect((await policy.getResourcePolicy(studio.endpoint, name, studio.signal)).ResourcePolicy, 'no document').toBeUndefined();

  const document = example.examplePolicy((await api.describeSecret(studio.endpoint, name, studio.signal)).ARN);
  if (document === undefined) throw new Error('examplePolicy gave no document for the ARN describeSecret gives');
  expect(
    (await policy.validateResourcePolicy(studio.endpoint, name, document, studio.signal)).PolicyValidationPassed,
    'the example passes validation',
  ).toBe(true);

  await policy.putResourcePolicy(studio.endpoint, name, document, false, studio.signal);
  const read = (await policy.getResourcePolicy(studio.endpoint, name, studio.signal)).ResourcePolicy;
  expect(read, 'a document').toBeDefined();
  expect(asJson(read), 'equal, as JSON, to the one the emulator reports').toEqual(asJson(await given.policy(name)));
  expect(asJson(read), 'and to the one given').toEqual(asJson(document));

  await policy.deleteResourcePolicy(studio.endpoint, name, studio.signal);
  expect((await policy.getResourcePolicy(studio.endpoint, name, studio.signal)).ResourcePolicy, 'no document').toBeUndefined();
  expect(await given.policy(name), 'directly too').toBeUndefined();
});

test('studio.secretsmanager-request-public-policy', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-public');
  const policy = await versionsPolicyApi(studio);
  const name = await given.secret(`${given.prefix}/public`);
  const other = await given.secret(`${given.prefix}/asked-directly`);
  const open = JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Principal: '*', Action: 'secretsmanager:GetSecretValue', Resource: '*' }],
  });
  const code = await codeOf(
    'a direct PutResourcePolicy of a public policy with BlockPublicPolicy',
    given.sm.putResourcePolicy({ SecretId: other, ResourcePolicy: open, BlockPublicPolicy: true }),
  );
  ctx.log(`the emulator refuses a public policy under BlockPublicPolicy with ${code}`);

  const validated = await policy.validateResourcePolicy(studio.endpoint, name, open, studio.signal);
  const directValidated = await given.sm.validateResourcePolicy({ SecretId: name, ResourcePolicy: open });
  expect(validated.PolicyValidationPassed, 'the policy does not pass validation').not.toBe(true);
  expect(directValidated.ValidationErrors?.length ?? 0, 'the emulator reports a validation error').toBeGreaterThan(0);
  expect(validated.ValidationErrors, 'the validation errors the emulator reports').toEqual(directValidated.ValidationErrors);

  const failure = await refused(
    'putResourcePolicy of a public policy with "block public policy" on',
    policy.putResourcePolicy(studio.endpoint, name, open, true, studio.signal),
  );
  expect(failure.code, 'the code the emulator answers the same request asked directly').toBe(code);
  expect(await given.policy(name), 'the emulator holds no policy for the secret').toBeUndefined();

  await policy.putResourcePolicy(studio.endpoint, name, open, false, studio.signal);
  expect(asJson(await given.policy(name)), 'the emulator holds it').toEqual(asJson(open));
});

test('studio.secretsmanager-request-rotation', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-rotation');
  const api = await secretsApi(studio);
  const rotation = await rotationReplicationApi(studio);
  const name = await given.secret(`${given.prefix}/rotated`);
  const arn = await given.rotationFunction();

  await rotation.rotateSecret(
    studio.endpoint,
    { SecretId: name, RotationLambdaARN: arn, RotationRules: { AutomaticallyAfterDays: 30 }, RotateImmediately: false },
    studio.signal,
  );
  const byDays = await api.describeSecret(studio.endpoint, name, studio.signal);
  expect(byDays.RotationEnabled, 'rotation is on (M3)').toBe(true);
  expect(byDays.RotationLambdaARN, 'the function given (M4)').toBe(arn);
  expect(byDays.RotationRules, 'the rules the emulator reports').toEqual((await given.describe(name)).RotationRules);
  expect(byDays.RotationRules?.AutomaticallyAfterDays, 'the interval given').toBe(30);

  await rotation.rotateSecret(
    studio.endpoint,
    {
      SecretId: name,
      RotationLambdaARN: arn,
      RotationRules: { ScheduleExpression: 'rate(10 days)', Duration: '2h' },
      RotateImmediately: false,
    },
    studio.signal,
  );
  const byExpression = await api.describeSecret(studio.endpoint, name, studio.signal);
  expect(byExpression.RotationRules?.ScheduleExpression, 'the expression given').toBe('rate(10 days)');
  expect(byExpression.RotationRules?.Duration, 'the window given').toBe('2h');

  await rotation.rotateSecret(studio.endpoint, { SecretId: name, RotateImmediately: true }, studio.signal);
  expect((await api.describeSecret(studio.endpoint, name, studio.signal)).RotationEnabled, 'rotation is still on').toBe(true);

  await rotation.cancelRotateSecret(studio.endpoint, name, studio.signal);
  const cancelled = await api.describeSecret(studio.endpoint, name, studio.signal);
  expect(cancelled.RotationEnabled, 'rotation is not on').not.toBe(true);
  expect(cancelled.RotationEnabled, 'as the emulator reports').toBe((await given.describe(name)).RotationEnabled);
});

test('studio.secretsmanager-request-region-choices', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-regions');
  const api = await secretsApi(studio);
  const regions = await regionSource(studio);
  const name = await given.secret(`${given.prefix}/placed`);

  const all = await regions.regionChoices(studio.endpoint, []).read(studio.endpoint, '', undefined, studio.signal);
  const codes = all.items.map((region) => region.code);
  const direct = await given.regions();
  expect(direct.length, 'the emulator gives Regions').toBeGreaterThan(0);
  expect(codes, 'the Region codes the emulator gives').toEqual(direct);

  const own = regions.regionOfArn((await api.describeSecret(studio.endpoint, name, studio.signal)).ARN);
  if (own === undefined) throw new Error("regionOfArn gave no Region for the secret's ARN");
  expect(codes, "the secret's own Region is one of them").toContain(own);
  const others = await regions.regionChoices(studio.endpoint, [own]).read(studio.endpoint, '', undefined, studio.signal);
  expect(
    others.items.map((region) => region.code),
    'every code but that one',
  ).toEqual(codes.filter((code) => code !== own));
});

test('studio.secretsmanager-request-replicas', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-replicas');
  const api = await secretsApi(studio);
  const rotation = await rotationReplicationApi(studio);
  const regions = await regionSource(studio);
  const name = await given.secret(`${given.prefix}/replicated`);
  const key = await given.key();
  const own = regions.regionOfArn((await api.describeSecret(studio.endpoint, name, studio.signal)).ARN);
  if (own === undefined) throw new Error("regionOfArn gave no Region for the secret's ARN");
  const choices = await regions.regionChoices(studio.endpoint, [own]).read(studio.endpoint, '', undefined, studio.signal);
  const [first, second] = choices.items.map((region) => region.code);
  if (first === undefined || second === undefined)
    throw new EnvError('regionChoices gave fewer than two Regions beside the secret\'s own');
  const replicas = (status: { Region?: string; KmsKeyId?: string; Status?: string }[] | undefined) =>
    (status ?? [])
      .map((replica) => ({ region: replica.Region, key: replica.KmsKeyId, status: replica.Status }))
      .sort((a, b) => String(a.region).localeCompare(String(b.region)));

  await rotation.replicateSecret(studio.endpoint, name, { Region: first }, studio.signal);
  const one = replicas((await api.describeSecret(studio.endpoint, name, studio.signal)).ReplicationStatus);
  expect(one.map((replica) => replica.region), 'a replica of that Region').toEqual([first]);
  expect(one, 'with the status the emulator reports').toEqual(replicas((await given.describe(name)).ReplicationStatus));

  await rotation.replicateSecret(studio.endpoint, name, { Region: second, KmsKeyId: key }, studio.signal);
  const two = replicas((await given.describe(name)).ReplicationStatus);
  expect(two.map((replica) => replica.region), 'the emulator reports both').toEqual([first, second].sort());
  expect(two.find((replica) => replica.region === second)?.key, 'the second with the key typed').toBe(key);

  await rotation.removeReplica(studio.endpoint, name, first, studio.signal);
  const left = replicas((await api.describeSecret(studio.endpoint, name, studio.signal)).ReplicationStatus);
  expect(left.map((replica) => replica.region), 'the second alone').toEqual([second]);
  expect(replicas((await given.describe(name)).ReplicationStatus), 'directly too').toEqual(left);
});
