// Request checks of ECS's tasks (issue 740, test-criteria.md, "Request scenarios of ECS"): the request functions a
// task's screens call, each with the input its caller gives it, and the emulator asked directly what it holds. A
// status, a stop code and an address are read from the emulator in the run; a task is waited for by asking the
// emulator directly until Studio's own `statusText` or `followsTask` says of its answer what the line names.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  attachmentDetail,
  ecsApi,
  isInstant,
  register,
  seeded,
  direct,
  STATUS_WORDS,
  tagsOf,
  tagsRead,
  taskAnswer,
  taskUntil,
} from './services/ecs/ecs-requests';
import { network } from './services/ecs/create-service';
import { taskDirect, taskIdsDirect, world, type Json } from './services/ecs/ecs';
import { waitFor } from './support/wait';

/** How long a check waits for a line a container writes to reach its log. */
const LOG_BOUND_MS = 60_000;

test('studio.ecs-request-run-and-stop-a-task', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-run');
  const api = await ecsApi(studio);
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const definition = await seed.definition(`${prefix}-family`);
  const { subnet, group } = await network(ctx, port);
  const ids = async (desiredStatus: 'RUNNING' | 'STOPPED') =>
    (await api.listTasks(studio.endpoint, cluster, { desiredStatus }, undefined, studio.signal)).tasks.map(
      (task) => task.id,
    );
  const read = async (id: string) => {
    const answer = await api.getTask(studio.endpoint, cluster, id, studio.signal);
    if (!answer.found) throw new Error(`getTask of ${id}: not found`);
    return answer.task;
  };

  const run = await api.runTask(
    studio.endpoint,
    {
      cluster,
      taskDefinition: definition,
      count: 1,
      launchType: 'FARGATE',
      networkConfiguration: {
        awsvpcConfiguration: { subnets: [subnet], securityGroups: [group], assignPublicIp: 'ENABLED' },
      },
    },
    studio.signal,
  );
  expect(run.taskIds.length, 'runTask with a count of 1: one ID').toBe(1);
  const id = run.taskIds[0] as string;
  expect((await read(id)).id, 'which getTask finds').toBe(id);
  expect((await taskDirect(ctx, port, cluster, id))?.id, 'and the emulator reports as a task of the cluster').toBe(id);

  const running = await taskUntil(ctx, port, cluster, id, 'running', (status) => api.statusText(status) === 'Running');
  const task = await read(id);
  const [family, revision] = definition.split(':');
  expect(
    api.definitionOf(task.definitionArn ?? ''),
    'once it runs: definitionOf gives the family and revision it was run with',
  ).toEqual({ family, revision: Number(revision) });
  expect(
    { subnet: task.subnet, privateIp: task.privateIp },
    'the subnet given and the private address the emulator reports',
  ).toEqual({ subnet, privateIp: attachmentDetail(running, 'privateIPv4Address') });
  expect(task.privateIp, 'the emulator reports a private address').toBeTruthy();
  expect([isInstant(task.createdAt), isInstant(task.startedAt)], 'its times are instants').toEqual([true, true]);
  expect(
    { follows: api.followsTask(task), needsRevision: api.needsRevision(task), service: api.serviceOfGroup(task.group) },
    'followsTask is true, needsRevision is false, and serviceOfGroup of its group gives none',
  ).toEqual({ follows: true, needsRevision: false, service: undefined });
  expect(task.group, 'the emulator reports a group for it').toBeTruthy();

  expect(await ids('RUNNING'), 'listTasks of the cluster under RUNNING holds the task').toContain(id);
  expect(await ids('STOPPED'), 'under STOPPED it does not').not.toContain(id);

  const more = await api.runTask(
    studio.endpoint,
    {
      cluster,
      taskDefinition: definition,
      count: 2,
      launchType: 'FARGATE',
      networkConfiguration: { awsvpcConfiguration: { subnets: [subnet], assignPublicIp: 'ENABLED' } },
    },
    studio.signal,
  );
  expect(more.taskIds.length, 'runTask with a count of 2 and no security group: two IDs').toBe(2);
  for (const other of more.taskIds) {
    expect((await taskDirect(ctx, port, cluster, other))?.id, `${other}: a task the emulator reports`).toBe(other);
  }

  await api.stopTask(studio.endpoint, cluster, id, studio.signal);
  const reported = await taskUntil(
    ctx,
    port,
    cluster,
    id,
    'stopped',
    (status) => !api.followsTask({ lastStatus: status }),
  );
  const stopped = await read(id);
  expect(
    { follows: api.followsTask(stopped), needsRevision: api.needsRevision(stopped) },
    'stopTask, once the emulator reports it stopped: followsTask is false, and needsRevision is false for one container',
  ).toEqual({ follows: false, needsRevision: false });
  expect(stopped.containers.length, 'the task has one container').toBe(1);
  for (const status of [task.lastStatus, stopped.lastStatus]) {
    expect(STATUS_WORDS, `statusText of ${String(status)}: a word of Studio's table`).toContain(api.statusText(status));
    expect(api.statusText(status), 'and not the status as it came').not.toBe(status);
  }
  expect(api.statusText(stopped.lastStatus), 'another word than before').not.toBe(api.statusText(task.lastStatus));
  expect(api.lastStatusType(stopped.lastStatus), 'lastStatusType differs').not.toBe(
    api.lastStatusType(task.lastStatus),
  );
  expect(
    api.stopOutcomeType(stopped.stopCode, api.essentialContainers(stopped, undefined)),
    'stopOutcomeType is information',
  ).toBe('info');
  expect(stopped.stopCode, 'the stop code is the one the emulator reports').toBe(reported.stopCode);
  expect(reported.stopCode, 'the emulator reports a stop code').toBeTruthy();
  expect(await ids('STOPPED'), 'listTasks under STOPPED holds it').toContain(id);

  // An ID of the form of the task's own, its characters turned round.
  const turned = [...id].reverse().join('');
  const none = turned === id ? `${id.slice(1)}0` : turned;
  if (
    [
      ...(await taskIdsDirect(ctx, port, cluster, 'RUNNING')),
      ...(await taskIdsDirect(ctx, port, cluster, 'STOPPED')),
    ].includes(none)
  ) {
    throw new EnvError(`the cluster holds a task ${none}, made up as one it does not hold`);
  }
  expect(
    await api.getTask(studio.endpoint, cluster, none, studio.signal),
    'getTask of an ID the cluster does not hold: not found',
  ).toEqual({ found: false });
});

test('studio.ecs-request-task-whose-command-ends', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-ends');
  const api = await ecsApi(studio);
  const exitCode = 3;
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const definition = await register(ctx, port, `${prefix}-family`, [
    { name: 'app', essential: true, script: `exit ${String(exitCode)}` },
    { name: 'side', essential: false },
  ]);
  const id = await seed.task(cluster, definition, await world(ctx, port));

  const reported = await taskUntil(
    ctx,
    port,
    cluster,
    id,
    'stopped',
    (status) => !api.followsTask({ lastStatus: status }),
  );
  const answer = await api.getTask(studio.endpoint, cluster, id, studio.signal);
  if (!answer.found) throw new Error(`getTask of ${id}: not found`);
  const task = answer.task;
  const [family, number] = definition.split(':');
  const revision = await api.getRevision(studio.endpoint, family as string, Number(number), studio.signal);
  if (!revision.found) throw new Error(`getRevision of ${definition}: not found`);
  const essential = api.essentialContainers(task, revision.revision.containers);

  expect(
    task.containers.map((container) => container.name).sort(),
    'the emulator reports both containers of the stopped task',
  ).toEqual(['app', 'side']);
  expect(
    essential?.map((container) => ({ name: container.name, exitCode: container.exitCode })),
    "getTask once the emulator reports it stopped: the essential container's exit code is the one chosen",
  ).toEqual([{ name: 'app', exitCode }]);
  expect(task.stopCode, 'the stop code is the one the emulator reports').toBe(reported.stopCode);
  expect(reported.stopCode, 'the emulator reports a stop code').toBeTruthy();
  expect(
    api.stopOutcomeType(task.stopCode, essential),
    "stopOutcomeType of the read with the revision's essential containers is an error",
  ).toBe('error');
  expect(
    { follows: api.followsTask(task), needsRevision: api.needsRevision(task) },
    'followsTask is false; needsRevision is true: stopped, of two containers and with its definition',
  ).toEqual({ follows: false, needsRevision: true });
});

test('studio.ecs-request-task-logs', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-logs');
  const api = await ecsApi(studio);
  const line = `a line of ${prefix}`;
  const logGroup = `${prefix}-logs`;
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const definition = await register(ctx, port, `${prefix}-family`, [
    { name: 'app', essential: true, script: `echo ${line}; sleep infinity`, logGroup },
    { name: 'side', essential: false },
  ]);
  const id = await seed.task(cluster, definition, await world(ctx, port));
  await taskAnswer(ctx, port, cluster, id);

  const logs = await api.getContainerLogs(studio.endpoint, definition, id, studio.signal);
  expect(
    logs.map(({ container, log }) => ({ container, group: log?.group, read: log !== undefined })),
    'getContainerLogs: the first container with a log to read, the second with none',
  ).toEqual([
    { container: 'app', group: logGroup, read: true },
    { container: 'side', group: undefined, read: false },
  ]);
  const log = logs[0]?.log;
  if (log === undefined) throw new Error('getContainerLogs gave no log for the first container');

  const first = await waitFor(LOG_BOUND_MS, async () => {
    const read = await api.getLogLines(studio.endpoint, log, undefined, studio.signal);
    return read.lines.length > 0 ? read : undefined;
  });
  if (first === undefined) throw new Error(`the log of ${id} held no line within the bound`);
  expect(
    first.lines.map((each) => each.message),
    "getLogLines with no token, repeated until it holds a line: the check's line",
  ).toContain(line);
  expect(
    first.lines.map((each) => isInstant(each.time)),
    'with a time that is an instant',
  ).toEqual(first.lines.map(() => true));
  expect(first.nextToken, 'it gives a token').toBeTruthy();
  const second = await api.getLogLines(studio.endpoint, log, first.nextToken, studio.signal);
  expect(
    second.lines.filter((each) => each.message === line),
    'with the token it gave: no line twice',
  ).toEqual([]);

  expect(
    await api.getLogLines(studio.endpoint, { group: `${prefix}-none`, stream: log.stream }, undefined, studio.signal),
    'getLogLines of a log in a group the emulator does not hold: "no log yet"',
  ).toEqual({ lines: [] });
});

// Issue 680 (test-criteria/ecs.md): the run form's tags.
test('studio.ecs-request-run-a-task-with-tags', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-ttags');
  const api = await ecsApi(studio);
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const definition = await seed.definition(`${prefix}-family`);
  const { subnet } = await world(ctx, port);
  const tags = { team: 'checks', stage: 'local' };

  const run = await api.runTask(
    studio.endpoint,
    {
      cluster,
      taskDefinition: definition,
      count: 1,
      launchType: 'FARGATE',
      tags: Object.entries(tags).map(([key, value]) => ({ key, value })),
      networkConfiguration: { awsvpcConfiguration: { subnets: [subnet], assignPublicIp: 'ENABLED' } },
    },
    studio.signal,
  );
  expect(
    { ids: run.taskIds.length, failures: run.failures },
    'runTask with two tags: the outcome as the page reads it, one ID and no failure',
  ).toEqual({ ids: 1, failures: [] });
  const id = run.taskIds[0] as string;
  const held = (
    (await direct(ctx, port, 'DescribeTasks', { cluster, tasks: [id], include: ['TAGS'] })).tasks as Json[] | undefined
  )?.[0];
  expect(tagsOf(held), 'the emulator reports the task with the tags').toEqual(tags);
  const read = await api.getTask(studio.endpoint, cluster, id, studio.signal);
  if (!read.found) throw new Error(`getTask of ${id}: not found`);
  expect(tagsRead(read.task.tags), 'getTask holds the tags the page shows').toEqual(tags);
});
