// The form "Create Event Function" in the built app served by `bun run serve`, in front of a real engine started for
// that Studio and the run's emulator (test-criteria.md, issue 84, Flow checks; requirement R6.2 to R6.6, R10.3): a
// function made through the form exists in the emulator with what the form sent and runs.
//
// `studio.lambda-function-create-appears-in-the-emulator`, the core scenario "creating" of Lambda. Issue 730 left it
// alone of this file's checks: the form's requests are held by `lambda-functions.requests.spec.ts`, and what the
// form does with their answers by Studio's unit tests.
//
// `studio.lambda-function-create-with-what-was-chosen` (issue 680, test-criteria/lambda.md): the same core scenario
// through the fields the form chooses from the emulator: a role, a key, a subnet and a security group made outside.
//
// Other checks make functions and roles on the run's emulator at the same time, so every name here is under the
// check's prefix `<p>`, and "nothing new in the emulator" compares the functions and roles a refused form could
// have made: those under `<p>`, and roles whose name starts with "-role-" (what "Create default role" would name for
// an empty function name, R6.5). Words and readers: `support/lambda-page.ts` and `support/lambda-list.ts`; direct
// calls: `support/lambda.ts`.

import { MadeNetwork } from './support/made-network';
import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import {
  attachedPoliciesDirect,
  BASIC_EXECUTION_POLICY,
  functionConfigurationDirect,
  functionNamesDirect,
  getFunctionDirect,
  getRoleDirect,
  invokeDirect,
  isGreeting,
  LambdaSeeded,
  listRolesDirect,
  settledFunction,
} from './services/lambda/lambda';
import { applyFilter, expectNames, flashTexts, functionPath, openList } from './services/lambda/lambda-list';
import {
  allowEverything,
  functionTagsDirect,
  makeKey,
  roleTrusting,
} from './services/lambda/lambda-given';
import {
  BEING_CREATED,
  chooseExistingRole,
  createdFlash,
  createForm,
  existingRoleField,
  fillForm,
  fillOptional,
  openCreateForm,
  runtimeOf,
  USE_ANOTHER_ROLE,
} from './services/lambda/lambda-page';
import { openSelect } from './support/form-choices';
import { Lines } from './support/lines';
import { checkPrefix, appeared, watchText } from './support/service-screens';

/** How long the form may take from "Create Event Function" to the function's page (three requests in order). */
const CREATE_BOUND_MS = 20_000;

/** The role name "Create default role" gives a function `name` starts with this (R6.5). */
const roleStart = (name: string) => `${name}-role-`;

/** The role's name from its ARN. */
const roleNameOf = (arn: string) => arn.split('/').pop() ?? '';

/** Waits until one of the area's Flashbar items holds every one of `parts`. */
async function expectFlash(page: Page, parts: string[], message: string): Promise<void> {
  await expect
    .poll(async () => (await flashTexts(page)).some((t) => parts.every((part) => t.includes(part))), {
      message,
      timeout: CREATE_BOUND_MS,
    })
    .toBe(true);
}

/** Presses "Create Event Function" and waits for the page of `name`. */
async function createAndOpen(page: Page, name: string): Promise<void> {
  await createForm(page).create.click(ACTION);
  await expect(page).toHaveURL(addressOf(functionPath(name)), { timeout: CREATE_BOUND_MS });
  await expect(heading(page, name), `the h1 "${name}"`).toBeVisible();
}

// ---------------------------------------------------------------------------------------------------------------

test('studio.lambda-function-create-appears-in-the-emulator', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'lfc-appears');
  const seeded = new LambdaSeeded(ctx, port, p);
  const made: string[] = [];
  const first = `${p}-new`;
  /** The role "Create default role" made for `first`, once the first line read it. */
  let defaultRole: string | null = null;

  await lines.line(
    'Create `<p>-new` as the form opens ("Node.js 24.x", "x86_64", "Create default role") → the function\'s page with `h1` `<p>-new` and the Flashbar naming the function and its role; "Being created" shows and clears without any action; a direct `GetFunction` returns the runtime and the handler Studio\'s table has for "Node.js 24.x", architecture `x86_64` and a role ARN under `/service-role/` whose name starts with `<p>-new-role-`',
    async () => {
      await openCreateForm(page);
      await watchText(page, BEING_CREATED);
      await createForm(page).name.fill(first, ACTION);
      await createAndOpen(page, first);
      made.push(first);
      const read = await getFunctionDirect(ctx, port, first);
      expect(read.found, `a direct GetFunction ${first}`).toBe(true);
      if (!read.found) return;
      const c = read.configuration;
      // What the form sends as it opens: the first runtime of Studio's table, and its starter's handler.
      const opened = runtimeOf('Node.js 24.x');
      ctx.log(
        `direct GetFunction ${first}: ${JSON.stringify({ runtime: c.Runtime, architectures: c.Architectures, handler: c.Handler, role: c.Role })}`,
      );
      defaultRole = roleNameOf(c.Role);
      expect(
        { runtime: c.Runtime, architectures: c.Architectures, handler: c.Handler },
        `what ${first} was created with`,
      ).toEqual({ runtime: opened.id, architectures: ['x86_64'], handler: opened.handler });
      expect(c.Role, 'the role ARN is under /service-role/').toContain(':role/service-role/');
      expect(defaultRole.startsWith(roleStart(first)), `the role ${defaultRole} starts with ${roleStart(first)}`).toBe(
        true,
      );
      await expectFlash(page, [createdFlash(first, defaultRole)], `the Flashbar "${createdFlash(first, defaultRole)}"`);
      await expect
        .poll(() => appeared(page, BEING_CREATED), {
          message: `"${BEING_CREATED}" was shown`,
          timeout: CREATE_BOUND_MS,
        })
        .toBe(true);
      await expect(
        page.getByRole('main').getByText(BEING_CREATED, { exact: true }),
        `"${BEING_CREATED}" clears`,
      ).toHaveCount(0, { timeout: CREATE_BOUND_MS });
      await expect(page).toHaveURL(addressOf(functionPath(first)));
    },
  );

  await lines.line(
    'A direct IAM `GetRole` returns that role, and `ListAttachedRolePolicies` lists `AWSLambdaBasicExecutionRole` for it',
    async () => {
      const role = defaultRole ?? (await listRolesDirect(ctx, port, roleStart(first)))[0]?.name ?? null;
      expect(role, `a role that starts with ${roleStart(first)}`).not.toBeNull();
      if (role === null) return;
      const got = await getRoleDirect(ctx, port, role);
      expect(got?.name, `a direct GetRole ${role}`).toBe(role);
      expect(got?.path, `the path of ${role}`).toBe('/service-role/');
      const policies = await attachedPoliciesDirect(ctx, port, role);
      ctx.log(`policies of ${role}: ${JSON.stringify(policies)}`);
      expect(
        policies.map((x) => x.arn),
        `the policies attached to ${role}`,
      ).toContain(BASIC_EXECUTION_POLICY);
    },
  );

  await lines.line('A direct `Invoke` of `<p>-new` once the function is settled → the greeting', async () => {
    await settledFunction(ctx, port, first, 'changed');
    const invoked = await invokeDirect(ctx, port, first);
    ctx.log(
      `Invoke ${first}: status ${String(invoked.status)} ${String(invoked.errorType)} ${invoked.payload.slice(0, 200)}`,
    );
    expect(invoked.status, `a direct Invoke ${first}`).toBe(200);
    expect(
      isGreeting(invoked.payload),
      `the payload of ${first} is the greeting: ${invoked.payload.slice(0, 200)}`,
    ).toBe(true);
  });

  await lines.line(
    'For each of "Node.js 22.x", "Python 3.14" and "Python 3.13", on "arm64", with "Use another role" and a role made directly → the function exists with that runtime, `arm64` and that role, its handler is the one Studio\'s table has for the runtime, and, once it is settled, a direct `Invoke` returns the greeting; no further role exists in the emulator\'s IAM',
    async () => {
      const roleName = `${p}-direct-role`;
      const roleArn = await seeded.role(roleName);
      const rolesBefore = (await listRolesDirect(ctx, port, p)).map((r) => r.name).sort();
      const found: string[] = [];
      for (const [label, tag] of [
        ['Node.js 22.x', 'node22'],
        ['Python 3.14', 'py314'],
        ['Python 3.13', 'py313'],
      ] as const) {
        const name = `${p}-${tag}`;
        const runtime = runtimeOf(label);
        await openCreateForm(page);
        await fillForm(page, { name, runtime: label, architecture: 'arm64', role: { name: roleName, arn: roleArn } });
        await createAndOpen(page, name);
        made.push(name);
        await expectFlash(page, [createdFlash(name, null)], `the Flashbar "${createdFlash(name, null)}"`);
        const c = await functionConfigurationDirect(ctx, port, name);
        ctx.log(
          `direct GetFunctionConfiguration ${name}: ${JSON.stringify({ runtime: c?.Runtime, architectures: c?.Architectures, handler: c?.Handler, role: c?.Role })}`,
        );
        const what =
          c === null ? null : { runtime: c.Runtime, architectures: c.Architectures, role: c.Role, handler: c.Handler };
        const wanted = { runtime: runtime.id, architectures: ['arm64'], role: roleArn, handler: runtime.handler };
        if (JSON.stringify(what) !== JSON.stringify(wanted)) {
          found.push(`${name}: ${JSON.stringify(what)}, not ${JSON.stringify(wanted)}`);
          continue;
        }
        try {
          await settledFunction(ctx, port, name, 'changed');
        } catch (e) {
          found.push((e as Error).message);
          continue;
        }
        const invoked = await invokeDirect(ctx, port, name);
        if (invoked.status !== 200 || !isGreeting(invoked.payload)) {
          found.push(`${name}: Invoke answered ${String(invoked.status)} ${invoked.payload.slice(0, 200)}`);
        }
      }
      expect(found, 'functions made with "Use another role" on arm64').toEqual([]);
      const rolesAfter = (await listRolesDirect(ctx, port, p)).map((r) => r.name).sort();
      expect(rolesAfter, 'the roles under <p> after the three forms: no further role').toEqual(rolesBefore);
    },
  );

  await lines.line('The list under the filter `<p>` shows every function created here', async () => {
    const direct = await functionNamesDirect(ctx, port, p);
    expect([...direct].sort(), 'a direct ListFunctions under <p>').toEqual([...made].sort());
    await openList(page);
    await applyFilter(page, p);
    await expectNames(page, direct, 'the rows under the filter <p>');
  });

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.lambda-function-create-with-what-was-chosen', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'lfc-chosen');
  // Given, made outside. The network first: it goes after the function placed in it.
  const network = await MadeNetwork.make(ctx, port, `${p}-group`, 86, 1);
  const seeded = new LambdaSeeded(ctx, port, p);
  const role = { name: `${p}-trusts-lambda`, arn: await seeded.role(`${p}-trusts-lambda`) };
  await allowEverything(ctx, port, role.name);
  const other = await roleTrusting(ctx, port, `${p}-trusts-ecs`, 'ecs-tasks.amazonaws.com');
  const key = await makeKey(ctx, port);
  const name = `${p}-fn`;

  await lines.line(
    'On Create function the developer chooses "Use another role" → the role that trusts Lambda is offered and the other role is not offered',
    async () => {
      await openCreateForm(page);
      await createForm(page).radio(USE_ANOTHER_ROLE).check(ACTION);
      const list = await openSelect(existingRoleField(page));
      await list.readToEnd();
      await list.expectOption(role.arn, role.name);
      await list.expectNone(other);
      await list.close();
    },
  );

  await lines.line(
    "The developer chooses that role, gives a description and a memory size, one variable, the key, the subnet and the group and one tag, and creates the function → Studio shows the function's page, and the emulator reports the function with that role, description, memory, variable, key, subnet and group (`GetFunctionConfiguration`) and the tag (`ListTags`)",
    async () => {
      await createForm(page).name.fill(name, ACTION);
      await chooseExistingRole(page, role);
      await fillOptional(page, {
        description: 'Chosen from the emulator',
        memory: '256',
        variable: ['STAGE', 'check'],
        key,
        network: { subnet: (network.subnetIds[0] as string), group: network.groupId },
        tag: ['team', 'checks'],
      });
      await createAndOpen(page, name);
      const c = await functionConfigurationDirect(ctx, port, name);
      expect(c, `a direct GetFunctionConfiguration ${name}`).not.toBeNull();
      if (c === null) return;
      const vpc = c.VpcConfig as { SubnetIds?: string[]; SecurityGroupIds?: string[] } | undefined;
      expect(
        {
          role: c.Role,
          description: c.Description,
          memory: c.MemorySize,
          variables: c.Environment?.Variables,
          key: c.KMSKeyArn,
          subnets: vpc?.SubnetIds,
          groups: vpc?.SecurityGroupIds,
        },
        `what ${name} was created with`,
      ).toEqual({
        role: role.arn,
        description: 'Chosen from the emulator',
        memory: 256,
        variables: { STAGE: 'check' },
        key,
        subnets: [(network.subnetIds[0] as string)],
        groups: [network.groupId],
      });
      expect(await functionTagsDirect(ctx, port, c.FunctionArn), `a direct ListTags of ${name}`).toEqual({
        team: 'checks',
      });
    },
  );

  lines.end();
});
