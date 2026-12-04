// Request checks of Step Functions' state machines and of the area's role choices (issue 741,
// test-criteria/states.md, "Request scenarios of Step Functions", the file of `machines-api.ts`, `machine-api.ts`,
// `create-api.ts`, `update-api.ts` and `area/components/role-choices.ts`; readings SF1, SF2, SF3, SF5, SF6, SF14,
// SF17, AR1, AR2). Each check names what it makes with its own prefix and removes it when it ends (`StatesSeeded`).
// A status, a message or an ARN a line compares is read from the emulator in the run; the page sizes are Studio's,
// read from its modules. No check asks `DescribeStateMachine` after a delete.

import { EnvError, type Ctx } from './support/check';
import { expect, test } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import { waitFor } from './support/wait';
import {
  createApi,
  everyPage,
  givesToken,
  machineApi,
  machineDirect,
  machineListed,
  machinesApi,
  machinesDirect,
  millis,
  PASS_DEFINITION,
  queries,
  refusalMessage,
  roleChoicesOf,
  rolesTruncated,
  sfn,
  statesFormat,
  StatesSeeded,
  tagsDirect,
  tagsOf,
  updateApi,
  WAIT_DEFINITION,
  executionApi,
  type EditableValues,
} from './services/states/states-requests';

/** The most machines or roles a check makes before it gives up on a second page. */
const MOST_MADE = 200;

test('studio.states-request-list-machines', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-machines');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await machinesApi(studio);
  const { typeWord } = await statesFormat(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const standard = await seeded.machine(`${prefix}-standard`, PASS_DEFINITION, role);
  const express = await seeded.machine(`${prefix}-express`, PASS_DEFINITION, role, { type: 'EXPRESS' });

  const listed = (await everyPage((token) => api.listStateMachines(studio.endpoint, token, studio.signal))).flat();
  const direct = await machinesDirect(ctx, seeded.port);
  for (const arn of [standard, express]) {
    const reported = direct.filter((row) => row.stateMachineArn === arn);
    expect(reported.length, `the emulator lists ${arn}`).toBe(1);
    expect(
      listed
        .filter((row) => row.arn === arn)
        .map((row) => ({ arn: row.arn, name: row.name, type: row.type, created: row.creationDate?.getTime() })),
      `${arn}: once, as the emulator reports it`,
    ).toEqual(
      reported.map((row) => ({ arn: row.stateMachineArn, name: row.name, type: row.type, created: millis(row.creationDate) })),
    );
  }
  const typeOf = (arn: string) => listed.find((row) => row.arn === arn)?.type;
  expect(typeOf(standard), 'the emulator gave a type').toBeTruthy();
  expect(typeOf(express), 'and another for the Express machine').not.toBe(typeOf(standard));
  expect(typeWord(typeOf(standard)), 'a word that is not the raw value (SF6)').not.toBe(typeOf(standard));
  expect(typeWord(typeOf(express)), 'a word that is not the raw value (SF6)').not.toBe(typeOf(express));
  expect(typeWord(typeOf(express)), 'not the same for the two').not.toBe(typeWord(typeOf(standard)));
});

test('studio.states-request-list-machines-pages', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-machine-pages');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await machinesApi(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const made: string[] = [];
  const make = async () => {
    made.push(await seeded.machine(`${prefix}-${String(made.length).padStart(3, '0')}`, PASS_DEFINITION, role));
  };
  await make();
  // The check's own machines fill a page too: a machine another check deleted may still be listed for a moment.
  while (made.length <= api.PAGE_SIZE || !(await givesToken(ctx, seeded.port, 'ListStateMachines', { maxResults: api.PAGE_SIZE }))) {
    if (made.length >= MOST_MADE)
      throw new EnvError(`a direct ListStateMachines of ${String(api.PAGE_SIZE)} gives no token after ${String(MOST_MADE)} machines`);
    await make();
  }
  // The emulator gives a token for a list that ends with the page; one more machine is then on the second page.
  await make();

  const pages = await everyPage((token) => api.listStateMachines(studio.endpoint, token, studio.signal));
  expect(pages[0]?.length, "no token: as many machines as Studio's page size").toBe(api.PAGE_SIZE);
  expect(pages.length, 'and a token').toBeGreaterThan(1);
  const first = new Set(pages[0]!.map((row) => row.arn));
  expect(
    pages[1]!.filter((row) => first.has(row.arn)),
    'the second page holds no machine of the first',
  ).toEqual([]);
  expect(pages[1]!.length, 'the second page holds a machine').toBeGreaterThan(0);
  const listed = pages.flat();
  for (const arn of made) expect(listed.filter((row) => row.arn === arn).length, `${arn} is given once`).toBe(1);
});

test('studio.states-request-read-a-machine', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-read-machine');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await machineApi(studio);
  const format = await statesFormat(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const name = `${prefix}-machine`;
  const given = { team: 'core', bare: '' };
  const arn = await seeded.machine(name, PASS_DEFINITION, role, { tags: given });
  const missing = `${arn}-none`;

  const read = await api.describeStateMachine(studio.endpoint, arn, studio.signal);
  const direct = await machineDirect(ctx, seeded.port, arn);
  expect(read.kind, "the machine's ARN: found").toBe('found');
  if (read.kind !== 'found') throw new Error('unreachable');
  const machine = read.machine;
  expect(
    {
      name: machine.name,
      type: machine.type,
      status: machine.status,
      role: machine.roleArn,
      created: machine.creationDate?.getTime(),
      definition: machine.definition,
      encryption: machine.encryption?.type,
      key: machine.encryption?.kmsKeyId,
      logging: machine.loggingLevel,
      tracing: machine.tracingEnabled,
    },
    'as the emulator reports it',
  ).toEqual({
    name: direct.name,
    type: direct.type,
    status: direct.status,
    role: direct.roleArn,
    created: millis(direct.creationDate),
    definition: direct.definition,
    encryption: direct.encryptionConfiguration?.type,
    key: direct.encryptionConfiguration?.kmsKeyId,
    logging: direct.loggingConfiguration?.level,
    tracing: direct.tracingConfiguration?.enabled,
  });
  expect(machine.definition, 'the definition as stored, on one line').toBe(PASS_DEFINITION);
  expect(machine.roleArn, 'the role given').toBe(role);

  // SF6: a word for each value given, never the raw value.
  for (const [what, raw, word] of [
    ['status', machine.status, format.machineStatusWord(machine.status)],
    ['encryption type', machine.encryption?.type, format.encryptionTypeWord(machine.encryption?.type)],
    ['logging level', machine.loggingLevel, format.loggingLevelWord(machine.loggingLevel)],
    ['tracing', machine.tracingEnabled, format.tracingWord(machine.tracingEnabled)],
  ] as const) {
    expect(raw, `the emulator gave a ${what}`).toBeDefined();
    expect(word, `the word of the ${what} is not the raw value`).not.toBe(String(raw));
    expect(word, `and is a word`).not.toBe('');
  }

  expect(format.machineName(arn), 'machineName: the name the machine was made with (SF5)').toBe(name);
  expect(await api.listMachineTags(studio.endpoint, arn, studio.signal), 'the two tags by key, the empty value kept').toEqual(given);
  expect(await tagsDirect(ctx, seeded.port, arn), 'as the emulator reports them').toEqual(given);

  for (const asked of [missing, 'not-an-arn']) {
    const message = await refusalMessage(ctx, seeded.port, 'DescribeStateMachine', { stateMachineArn: asked });
    expect(await api.describeStateMachine(studio.endpoint, asked, studio.signal), `${asked}: not found (SF1)`).toEqual({
      kind: 'not-found',
      message,
    });
  }
});

test('studio.states-request-check-a-name-and-a-definition', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-checks');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await createApi(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const name = `${prefix}-held`;
  await seeded.machine(name, PASS_DEFINITION, role);

  expect(await api.checkMachineName(studio.endpoint, name, studio.signal), "the machine's name (SF1, SF2)").toBe('held');
  expect(await api.checkMachineName(studio.endpoint, `${prefix}-none`, studio.signal), 'a name not held').toBe('free');

  expect(await api.checkDefinition(studio.endpoint, PASS_DEFINITION, 'STANDARD', studio.signal), 'a Pass definition (SF3)').toEqual({
    result: 'valid',
  });
  const broken = JSON.stringify({ StartAt: 'A', States: { A: { Type: 'Pass', Next: 'Missing' } } });
  const direct = await sfn(ctx, seeded.port, 'ValidateStateMachineDefinition', { definition: broken, type: 'STANDARD' });
  const diagnostics = (direct.body.diagnostics ?? []) as { code?: string; message?: string; location?: string }[];
  if (direct.status !== 200 || diagnostics.length === 0)
    throw new EnvError('the emulator, asked directly, gives no diagnostic for a state that names a next state not there');
  const checked = await api.checkDefinition(studio.endpoint, broken, 'STANDARD', studio.signal);
  expect(checked.result, 'a next state that is not there: invalid (SF3)').toBe('invalid');
  if (checked.result !== 'invalid') throw new Error('unreachable');
  const shown = (diagnostic: { code?: string; message?: string; location?: string }) => ({
    code: diagnostic.code || undefined,
    message: diagnostic.message || undefined,
    location: diagnostic.location || undefined,
  });
  expect(checked.diagnostics.map(shown), 'with the diagnostics of the same validation asked directly').toEqual(diagnostics.map(shown));

  expect(await api.checkDefinition(studio.endpoint, PASS_DEFINITION, 'EXPRESS', studio.signal), 'the Pass definition and Express').toEqual({
    result: 'valid',
  });
});

test('studio.states-request-create-a-machine', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-create');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await createApi(studio);
  const { machineName } = await statesFormat(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const key = await seeded.key(`${prefix}-key`);
  const definition = JSON.stringify(JSON.parse(PASS_DEFINITION), null, 2);
  expect(definition.split('\n').length, 'the definition is over several lines').toBeGreaterThan(1);

  const tagged = await api.createStateMachine(
    studio.endpoint,
    { name: `${prefix}-tagged`, definition, roleArn: role, type: 'STANDARD', tags: [{ key: 'team', value: 'core' }] },
    studio.signal,
  );
  const taggedDirect = await machineDirect(ctx, seeded.port, tagged);
  expect(
    { name: taggedDirect.name, type: taggedDirect.type, role: taggedDirect.roleArn, definition: taggedDirect.definition },
    'the emulator reports that name, type and role, and a definition equal to the text sent',
  ).toEqual({ name: `${prefix}-tagged`, type: 'STANDARD', role, definition });
  expect(await tagsDirect(ctx, seeded.port, tagged), 'and the tag').toEqual({ team: 'core' });

  const express = await api.createStateMachine(
    studio.endpoint,
    { name: `${prefix}-express`, definition, roleArn: role, type: 'EXPRESS', tags: [] },
    studio.signal,
  );
  expect((await machineDirect(ctx, seeded.port, express)).type, 'Express: the emulator reports that type').toBe('EXPRESS');
  expect(await tagsDirect(ctx, seeded.port, express), 'and no tag').toEqual({});

  const encrypted = await api.createStateMachine(
    studio.endpoint,
    {
      name: `${prefix}-encrypted`,
      definition,
      roleArn: role,
      type: 'STANDARD',
      customerKey: { keyArn: key, reusePeriodSeconds: 300 },
      tags: [],
    },
    studio.signal,
  );
  const encryption = (await machineDirect(ctx, seeded.port, encrypted)).encryptionConfiguration;
  expect(
    { key: encryption?.kmsKeyId, period: encryption?.kmsDataKeyReusePeriodSeconds },
    "the key and the reuse period 300: the emulator reports the key's ARN and that period",
  ).toEqual({ key, period: 300 });

  for (const [arn, name] of [
    [tagged, `${prefix}-tagged`],
    [express, `${prefix}-express`],
    [encrypted, `${prefix}-encrypted`],
  ] as const)
    expect(machineName(arn), 'machineName of the ARN given: the name sent (SF5)').toBe(name);
});

test('studio.states-request-update-a-machine', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-update');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await updateApi(studio);
  const first = await seeded.trustedRole(`${prefix}-role-1`);
  const second = await seeded.trustedRole(`${prefix}-role-2`);
  const key = await seeded.key(`${prefix}-key`);
  const arn = await seeded.machine(`${prefix}-machine`, PASS_DEFINITION, first);
  const other = JSON.stringify({ StartAt: 'Q', States: { Q: { Type: 'Pass', End: true } } }, null, 2);
  let held: EditableValues = { definition: PASS_DEFINITION, roleArn: first, encryption: { type: 'AWS_OWNED_KEY' } };
  /** Saves the form `now` as the Edit page does: the changes from what the form opened with. */
  const save = async (now: EditableValues) => {
    await api.updateStateMachine(studio.endpoint, arn, api.changesOf(held, now), studio.signal);
    held = now;
    return machineDirect(ctx, seeded.port, arn);
  };

  const roleChanged = await save({ ...held, roleArn: second });
  expect(
    { role: roleChanged.roleArn, definition: roleChanged.definition },
    'the role alone: the second role and the definition held before (SF17)',
  ).toEqual({ role: second, definition: PASS_DEFINITION });

  const definitionChanged = await save({ ...held, definition: other });
  expect(
    { role: definitionChanged.roleArn, definition: definitionChanged.definition },
    'the definition alone: that definition as sent and the role held',
  ).toEqual({ role: second, definition: other });

  const encrypted = await save({ ...held, encryption: { type: 'CUSTOMER_MANAGED_KMS_KEY', keyArn: key } });
  expect(
    { key: encrypted.encryptionConfiguration?.kmsKeyId, definition: encrypted.definition },
    "the encryption alone, to the key: the key's ARN and the definition held (SF17)",
  ).toEqual({ key, definition: other });

  const owned = await save({ ...held, encryption: { type: 'AWS_OWNED_KEY' } });
  expect(owned.encryptionConfiguration?.kmsKeyId ?? '', 'back to the AWS owned key: an encryption with no key').toBe('');
  expect(owned.definition, 'and the definition held').toBe(other);
});

/** The bound of the wait for a deleted machine to leave the emulator's list. */
const UNLISTED_BOUND_MS = 5_000;

/** Whether `ListStateMachines`, asked directly until it does within the bound, no longer lists the machine `arn`. */
async function unlisted(ctx: Ctx, port: number, arn: string): Promise<boolean> {
  return (await waitFor(UNLISTED_BOUND_MS, async () => ((await machineListed(ctx, port, arn)) ? undefined : true))) === true;
}

test('studio.states-request-tags-and-delete', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-tags-delete');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await machineApi(studio);
  const machines = await machinesApi(studio);
  const executions = await executionApi(studio);
  const { isRunning } = await queries(studio);
  const { tagChanges } = await tagsOf(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  let held: Record<string, string> = { a: '1', b: '2' };
  const tagged = await seeded.machine(`${prefix}-tagged`, PASS_DEFINITION, role, { tags: held });
  const idle = await seeded.machine(`${prefix}-idle`, PASS_DEFINITION, role);
  const waiting = await seeded.machine(`${prefix}-waiting`, WAIT_DEFINITION, role);
  const running = await seeded.start(waiting, 'w-1', {});
  /** Saves `after` as the Manage tags dialog does, and asserts the emulator reports exactly it. */
  const save = async (after: Record<string, string>, what: string) => {
    await api.saveMachineTags(studio.endpoint, tagged, tagChanges(held, after), studio.signal);
    expect(await tagsDirect(ctx, seeded.port, tagged), `${what}: the emulator reports exactly these`).toEqual(after);
    held = after;
  };

  await save({ b: '3', c: '' }, 'a removed, b changed, c put with an empty value');
  expect(await api.listMachineTags(studio.endpoint, tagged, studio.signal), 'listMachineTags gives the same').toEqual({ b: '3', c: '' });
  await save({ b: '3' }, 'a removal alone');
  await save({ b: '3', d: '4' }, 'a put alone');

  expect(await machineListed(ctx, seeded.port, idle), 'the emulator lists the machine with no execution').toBe(true);
  await machines.deleteStateMachine(studio.endpoint, idle, studio.signal);
  expect(await unlisted(ctx, seeded.port, idle), 'deleted: ListStateMachines does not list it').toBe(true);

  expect(isRunning(await executions.describeExecution(studio.endpoint, running, studio.signal)), 'the execution is running').toBe(true);
  await machines.deleteStateMachine(studio.endpoint, waiting, studio.signal);
  expect(await unlisted(ctx, seeded.port, waiting), 'with a running execution: not listed (SF14)').toBe(true);
  expect(
    (await executions.describeExecution(studio.endpoint, running, studio.signal)).kind,
    'and describeExecution of the execution gives not found (SF1)',
  ).toBe('not-found');
});

test('studio.states-request-role-choices', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-roles');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await roleChoicesOf(studio);
  const trusted = await seeded.trustedRole(`${prefix}-states`);
  const plain = await seeded.plainRole(`${prefix}-lambda`);
  const made = new Map<string, string>([
    [`${prefix}-states`, trusted],
    [`${prefix}-lambda`, plain],
  ]);
  while (!(await rolesTruncated(ctx, seeded.port, api.ROLE_PAGE_SIZE))) {
    if (made.size >= MOST_MADE)
      throw new EnvError(`a direct ListRoles of ${String(api.ROLE_PAGE_SIZE)} is not truncated after ${String(MOST_MADE)} roles`);
    const name = `${prefix}-more-${String(made.size).padStart(3, '0')}`;
    made.set(name, await seeded.plainRole(name));
  }

  const first = await api.readRolePage(studio.endpoint, undefined, studio.signal);
  expect(first.roles.length, "no marker: as many roles as Studio's page size (AR1)").toBe(api.ROLE_PAGE_SIZE);
  expect(first.nextMarker, 'and a marker').toBeTruthy();

  const pages = await everyPage(async (marker) => {
    const page = await api.readRolePage(studio.endpoint, marker, studio.signal);
    return page.nextMarker === undefined ? { items: page.roles } : { items: page.roles, next: page.nextMarker };
  });
  const roles = pages.flat();
  for (const [name, arn] of made)
    expect(
      roles.filter((role) => role.name === name).map((role) => role.arn),
      `${name}: once, with the ARN the emulator reports (AR1)`,
    ).toEqual([arn]);

  const policy = (arn: string) => roles.find((role) => role.arn === arn)?.trustPolicy;
  expect(api.trustsService(policy(trusted), 'states.amazonaws.com'), 'the first trusts Step Functions (AR2)').toBe(true);
  expect(api.trustsService(policy(plain), 'states.amazonaws.com'), 'the second does not').toBe(false);
  expect(api.trustsService(policy(trusted), 'lambda.amazonaws.com'), 'the first does not trust Lambda').toBe(false);
  expect(api.trustsService(policy(plain), 'lambda.amazonaws.com'), 'the second does').toBe(true);

  const source = api.roleChoices(studio.endpoint);
  const options = (await everyPage((token) => source.read(studio.endpoint, '', token, studio.signal)))
    .flat()
    .map((role) => source.optionOf(role));
  for (const arn of [trusted, plain])
    expect(options.filter((option) => option.value === arn).length, `an option whose value is ${arn}`).toBe(1);
});
