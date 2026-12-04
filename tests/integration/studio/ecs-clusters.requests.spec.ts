// Request checks of ECS's clusters and task definitions (issue 740, test-criteria.md, "Request scenarios of ECS"):
// the request functions the screens call, each with the input its caller gives it, and the emulator asked directly
// what it holds. What the emulator reports (an order, a token, a revision number) is read from it in the run.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  direct,
  ecsApi,
  readBetween,
  register,
  revisionsNewestFirst,
  seeded,
  tagsRead,
} from './services/ecs/ecs-requests';
import { clusterDirect, clusterNamesDirect, definitionDirect, type Json } from './services/ecs/ecs';

const padded = (index: number) => String(index).padStart(2, '0');
const sorted = (values: readonly string[]) => [...values].sort();

/** Every page of a token list of Studio's, from no token to the end, with whether the first gave a token. */
async function everyPage<T>(
  read: (token: string | undefined) => Promise<{ items: T[]; next: string | undefined }>,
): Promise<{ items: T[]; sizes: number[]; firstGaveToken: boolean }> {
  const items: T[] = [];
  const sizes: number[] = [];
  let firstGaveToken = false;
  let token: string | undefined;
  for (let page = 0; ; page++) {
    if (page === 200) throw new Error('the list gave a token for 200 pages');
    const answer = await read(token);
    if (page === 0) firstGaveToken = answer.next !== undefined;
    items.push(...answer.items);
    sizes.push(answer.items.length);
    token = answer.next;
    if (token === undefined) return { items, sizes, firstGaveToken };
  }
}

test('studio.ecs-request-clusters', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-clusters');
  const api = await ecsApi(studio);
  const names: string[] = [];
  for (let index = 0; index < 26; index++) names.push(await seed.cluster(`${prefix}-${padded(index)}`));

  const listed = await readBetween(
    'the clusters',
    async () => sorted(await clusterNamesDirect(ctx, port)),
    () =>
      everyPage(async (token) => {
        const page = await api.listClusters(studio.endpoint, token, studio.signal);
        return { items: page.clusters, next: page.nextToken };
      }),
  );
  expect(listed.studio.firstGaveToken, 'listClusters with no token: the first page gives a token').toBe(true);
  for (const name of names) {
    const reported = ((await direct(ctx, port, 'DescribeClusters', { clusters: [name] })).clusters as Json[] | undefined)?.[0];
    if (reported === undefined) throw new EnvError(`a direct DescribeClusters gives no cluster ${name}`);
    expect(
      listed.studio.items
        .filter((cluster) => cluster.name === name)
        .map((cluster) => ({
          services: cluster.activeServices,
          running: cluster.runningTasks,
          pending: cluster.pendingTasks,
        })),
      `${name}: once, with the counts as the emulator reports them`,
    ).toEqual([
      {
        services: reported.activeServicesCount,
        running: reported.runningTasksCount,
        pending: reported.pendingTasksCount,
      },
    ]);
  }

  const one = names[7] as string;
  const raw = ((await direct(ctx, port, 'DescribeClusters', { clusters: [one] })).clusters as Json[])[0];
  const read = await api.getCluster(studio.endpoint, one, studio.signal);
  expect(read, 'getCluster of one: found, with its ARN and counts as the emulator reports them').toMatchObject({
    found: true,
    cluster: {
      name: raw.clusterName,
      arn: raw.clusterArn,
      activeServices: raw.activeServicesCount,
      runningTasks: raw.runningTasksCount,
      pendingTasks: raw.pendingTasksCount,
    },
  });
  expect(typeof raw.clusterArn, 'the emulator reports an ARN for it').toBe('string');

  const made = `${prefix}-made`;
  await api.createCluster(studio.endpoint, made, studio.signal);
  expect(
    (await clusterDirect(ctx, port, made))?.name,
    'createCluster: the emulator reports a cluster of that name',
  ).toBe(made);
  expect((await api.getCluster(studio.endpoint, made, studio.signal)).found, 'which getCluster finds').toBe(true);

  await api.deleteCluster(studio.endpoint, made, studio.signal);
  expect(
    await api.getCluster(studio.endpoint, made, studio.signal),
    'deleteCluster: getCluster gives "not found"',
  ).toEqual({
    found: false,
  });
  expect(
    (await clusterNamesDirect(ctx, port)).filter((name) => name === made),
    'and a direct ListClusters holds no cluster of that name',
  ).toEqual([]);
});

test('studio.ecs-request-task-definitions', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-definitions');
  const api = await ecsApi(studio);
  const families: string[] = [];
  for (let index = 0; index < 26; index++) {
    const family = `${prefix}-f${padded(index)}`;
    await seed.definition(family);
    families.push(family);
  }
  const many = families[0] as string;
  for (let revision = 2; revision <= 27; revision++) await seed.definition(many);
  await seed.deregister(`${many}:1`);
  const two = families[1] as string;
  const logGroup = `${prefix}-logs`;
  const logging = await register(ctx, port, two, [
    { name: 'app', essential: true, logGroup },
    { name: 'side', essential: false },
  ]);
  const number = Number(logging.slice(logging.lastIndexOf(':') + 1));

  const start = `${prefix}-f`;
  const first = await api.listFamilies(studio.endpoint, start, undefined, studio.signal);
  expect(first.items.length, "listFamilies with the prefix and no token: a page of Studio's size").toBe(
    api.DEFINITIONS_PAGE_SIZE,
  );
  expect(first.nextToken, 'and a token').toBeTruthy();
  const second = await api.listFamilies(studio.endpoint, start, first.nextToken, studio.signal);
  expect(second.nextToken, 'with that token: no token').toBeUndefined();
  expect(sorted([...first.items, ...second.items]), 'and the one left: the 26 families once each').toEqual(
    sorted(families),
  );
  expect(
    await api.listFamilies(studio.endpoint, `${prefix}-none`, undefined, studio.signal),
    'with a prefix no family has: none',
  ).toEqual({ items: [] });

  const active = await revisionsNewestFirst(ctx, port, many, 'ACTIVE');
  expect(active.length, 'the 26 active revisions of the Given, directly').toBe(26);
  const page1 = await api.listRevisions(studio.endpoint, many, 'ACTIVE', undefined, studio.signal);
  expect(page1.items.length, 'listRevisions under ACTIVE: the first page holds 25').toBe(api.DEFINITIONS_PAGE_SIZE);
  expect(page1.nextToken, 'and gives a token').toBeTruthy();
  const page2 = await api.listRevisions(studio.endpoint, many, 'ACTIVE', page1.nextToken, studio.signal);
  expect(page2.nextToken, 'the second gives no token').toBeUndefined();
  expect(
    [...page1.items, ...page2.items].map((row) => row.value),
    'the 26 active revisions once each, in the order a direct ListTaskDefinitions gives them',
  ).toEqual(active);
  expect(
    (await api.listRevisions(studio.endpoint, many, 'INACTIVE', undefined, studio.signal)).items.map(
      (row) => row.value,
    ),
    'under INACTIVE: the deregistered one alone',
  ).toEqual([`${many}:1`]);
  expect(
    (await api.listRevisions(studio.endpoint, many, 'ACTIVE', undefined, studio.signal, 1)).items.map(
      (row) => row.value,
    ),
    'under ACTIVE with a page of 1: the newest alone',
  ).toEqual([active[0]]);

  const reported = await definitionDirect(ctx, port, logging);
  if (reported === null) throw new EnvError(`a direct DescribeTaskDefinition gives no revision ${logging}`);
  const read = await api.getRevision(studio.endpoint, two, number, studio.signal);
  if (!read.found) throw new Error(`getRevision of ${logging}: not found`);
  const revision = read.revision;
  expect(
    {
      family: revision.family,
      revision: revision.revision,
      networkMode: revision.networkMode,
      cpu: revision.cpu,
      memory: revision.memory,
      executionRoleArn: revision.executionRoleArn,
      taskRoleArn: revision.taskRoleArn,
      containers: revision.containers.map(({ name, image, essential, logGroup: group }) => ({
        name,
        image,
        essential,
        logGroup: group,
      })),
    },
    'getRevision: the containers, images, CPU, memory, roles and network mode the emulator reports',
  ).toEqual({
    family: reported.family,
    revision: reported.revision,
    networkMode: reported.networkMode,
    cpu: reported.cpu,
    memory: reported.memory,
    executionRoleArn: reported.executionRoleArn,
    taskRoleArn: reported.taskRoleArn,
    containers: (reported.containerDefinitions as Json[]).map((container) => ({
      name: container.name,
      image: container.image,
      essential: container.essential,
      logGroup: container.logConfiguration?.options?.['awslogs-group'],
    })),
  });
  expect(
    revision.containers.map((container) => container.logGroup),
    'the logging container with its log group and the other with none',
  ).toEqual([logGroup, undefined]);

  // `essentialContainers` reads the revision's containers for a task of the same containers.
  const task = { containers: revision.containers.map(({ name }) => ({ name })) };
  expect(
    api.essentialContainers(task, revision.containers)?.map((container) => container.name),
    'essentialContainers of that read: the first container alone',
  ).toEqual(['app']);
  expect(api.essentialText(revision.containers[0]?.essential), 'essentialText differs between the two').not.toBe(
    api.essentialText(revision.containers[1]?.essential),
  );

  expect(
    await api.getRevision(studio.endpoint, two, number + 50, studio.signal),
    'getRevision of a number the family does not have: not found',
  ).toEqual({ found: false });
  expect(
    await api.getRevision(studio.endpoint, `${prefix}-none`, 1, studio.signal),
    'of a family not held: not found',
  ).toEqual({ found: false });
});

test('studio.ecs-request-register-a-task-definition', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-register');
  const api = await ecsApi(studio);
  const starter = JSON.parse(api.STARTER) as { containerDefinitions: Json[]; memory: string };
  const family = `${prefix}-reg`;
  const shape = (containers: Json[]) =>
    containers.map((container) => ({
      name: container.name,
      image: container.image,
      essential: container.essential,
      command: container.command,
      logGroup: container.logConfiguration?.options?.['awslogs-group'],
    }));

  const made = await api.registerTaskDefinition(studio.endpoint, { ...starter, family }, studio.signal);
  expect(made.family, 'registerTaskDefinition gives the family it was given').toBe(family);
  const reported = await definitionDirect(ctx, port, `${made.family}:${String(made.revision)}`);
  if (reported === null) throw new EnvError(`a direct DescribeTaskDefinition gives no revision of ${family}`);
  expect(
    shape(reported.containerDefinitions as Json[]),
    "the starter's members and a family of the prefix: a revision the emulator reports with those containers",
  ).toEqual(shape(starter.containerDefinitions));

  const read = await api.getRevision(studio.endpoint, made.family, made.revision, studio.signal);
  if (!read.found) throw new Error(`getRevision of ${family}: not found`);
  const memory = String(Number(starter.memory) * 2);
  const next = await api.registerTaskDefinition(
    studio.endpoint,
    { ...api.registerMembersOf(read.revision.answer), memory },
    studio.signal,
  );
  expect(next, 'registered again with the members getRevision gives, one changed: the next of the family').toEqual({
    family,
    revision: made.revision + 1,
  });
  const changed = await definitionDirect(ctx, port, `${family}:${String(next.revision)}`);
  expect(
    { memory: changed?.memory, containers: shape((changed?.containerDefinitions ?? []) as Json[]) },
    'which the emulator reports with the change, and the containers as they were',
  ).toEqual({ memory, containers: shape(starter.containerDefinitions) });
});

test('studio.ecs-request-definition-choices', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-choices');
  const api = await ecsApi(studio);
  const families: string[] = [];
  for (let index = 0; index < 51; index++) {
    const family = `${prefix}-c${padded(index)}`;
    await seed.definition(family);
    families.push(family);
  }
  const many = `${prefix}-many`;
  const registered: string[] = [];
  for (let revision = 0; revision < 51; revision++) registered.push(await seed.definition(many));
  const mixed = `${prefix}-run`;
  const runs = await seed.definition(mixed);
  await register(ctx, port, mixed, [{ name: 'app', essential: true }], 'bridge');
  await seed.deregister(await seed.definition(mixed));

  const listed = await readBetween(
    'the families',
    async () => {
      const held: string[] = [];
      let token: string | undefined;
      for (let page = 0; page < 200; page++) {
        const json = await direct(ctx, port, 'ListTaskDefinitionFamilies', {
          status: 'ACTIVE',
          maxResults: 100,
          ...(token === undefined ? {} : { nextToken: token }),
        });
        held.push(...((json.families ?? []) as string[]));
        token = json.nextToken as string | undefined;
        if (token === undefined || token === '') break;
      }
      return sorted(held);
    },
    () =>
      everyPage(async (token) => {
        const page = await api.listFamilyChoices(studio.endpoint, token, studio.signal);
        return { items: page.items, next: page.next };
      }),
  );
  expect(listed.studio.firstGaveToken, 'listFamilyChoices with no token: the first page gives a token').toBe(true);
  expect(
    sorted(listed.studio.items.filter((family) => families.includes(family))),
    'to the end: each of the 51 families once',
  ).toEqual(sorted(families));

  const first = await api.listRevisionChoices(studio.endpoint, many, undefined, studio.signal);
  expect(first.items.length, "listRevisionChoices of the second family: a page of Studio's size").toBe(
    api.CHOICES_PAGE_SIZE,
  );
  expect(first.next, 'and a token').toBeTruthy();
  const second = await api.listRevisionChoices(studio.endpoint, many, first.next, studio.signal);
  expect(second.next, 'with that token: no token').toBeUndefined();
  const choices = [...first.items, ...second.items];
  expect(
    sorted(choices.map((choice) => `${choice.family}:${String(choice.revision)}`)),
    'and the one left: each with the family and the number the emulator gave at registration',
  ).toEqual(sorted(registered));
  expect(
    choices.map((choice) => choice.value),
    'the value of each is its family and number',
  ).toEqual(choices.map((choice) => `${choice.family}:${String(choice.revision)}`));

  expect(
    (await api.listFargateRevisions(studio.endpoint, mixed, undefined, studio.signal)).items.map(
      (choice) => choice.value,
    ),
    'listFargateRevisions of the third family: the first revision alone',
  ).toEqual([runs]);
});

// Issue 680 (test-criteria/ecs.md): the cluster form's tags, and the revision sources' descriptions.

test('studio.ecs-request-create-a-cluster-with-tags', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-ctags');
  const api = await ecsApi(studio);
  const name = `${prefix}-tagged`;
  const tags = { team: 'checks', stage: 'local' };

  await api.createCluster(
    studio.endpoint,
    name,
    studio.signal,
    Object.entries(tags).map(([key, value]) => ({ key, value })),
  );
  expect((await clusterDirect(ctx, port, name))?.tags, 'createCluster with two tags: the emulator holds the cluster with them').toEqual(tags);
  const read = await api.getCluster(studio.endpoint, name, studio.signal);
  if (!read.found) throw new Error(`getCluster of ${name}: not found`);
  expect(tagsRead(read.cluster.tags), 'getCluster holds the tags the page shows').toEqual(tags);
});

test('studio.ecs-request-revision-choices-described', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-described');
  const api = await ecsApi(studio);
  const family = `${prefix}-family`;
  const registered: string[] = [];
  for (const [cpu, memory] of [
    ['256', '512'],
    ['512', '1024'],
  ]) {
    const json = await direct(ctx, port, 'RegisterTaskDefinition', {
      family,
      networkMode: 'awsvpc',
      requiresCompatibilities: ['FARGATE'],
      cpu,
      memory,
      containerDefinitions: [{ name: 'app', image: 'busybox', essential: true, command: ['sh', '-c', 'sleep infinity'] }],
    });
    registered.push(`${family}:${String(json.taskDefinition.revision)}`);
  }
  /** What the emulator reports of a revision, in the words Studio's option describes it with. */
  const reported = async (revision: string) => {
    const held = await definitionDirect(ctx, port, revision);
    if (held === null) throw new EnvError(`a direct DescribeTaskDefinition gives no ${revision}`);
    return { value: revision, description: `${String(held.cpu)} CPU units · ${String(held.memory)} MB · ${String(held.networkMode)}` };
  };
  const expected = [await reported(registered[0] as string), await reported(registered[1] as string)];
  expect(expected[0]?.description, 'Given: the emulator reports the two revisions with different CPU and memory').not.toBe(
    expected[1]?.description,
  );
  const byValue = (rows: readonly { value: string }[]) => [...rows].sort((a, b) => (a.value < b.value ? -1 : 1));

  for (const [what, source] of [
    ['the revision source', api.revisionChoices(studio.endpoint, family)],
    ["the Fargate revision source (a service's and a task's forms)", api.fargateRevisionChoices(studio.endpoint, family)],
  ] as const) {
    const page = await source.read(studio.endpoint, undefined, undefined, studio.signal);
    expect(
      byValue(page.items.map(({ value, description }) => ({ value, description }))),
      `${what}'s read: each revision with the CPU, memory and network mode the emulator reports for it`,
    ).toEqual(byValue(expected));
  }
});
