// Request checks of ECS's services (issue 740, test-criteria.md, "Request scenarios of ECS"): the request functions
// a service's screens call, each with the input its caller gives it, and the emulator asked directly what it holds.
// A status, a count and a deployment are read from the emulator in the run; a service is waited for by asking until
// Studio's own `followsService` is false for it.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  direct,
  ecsApi,
  isInstant,
  networkOf,
  seeded,
  serviceAnswer,
  tagsOf,
  tagsRead,
  type StudioService,
} from './services/ecs/ecs-requests';
import { network } from './services/ecs/create-service';
import { lastPart, serviceNamesDirect, STATE_BOUND_MS, taskIdsDirect, world, type Json } from './services/ecs/ecs';
import { waitFor } from './support/wait';

const sorted = (values: readonly string[]) => [...values].sort();

test('studio.ecs-request-list-and-read-services', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-services');
  const api = await ecsApi(studio);
  const w = await world(ctx, port);
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const definition = await seed.definition(`${prefix}-family`);
  const names: string[] = [];
  for (let index = 0; index < 11; index++) {
    names.push(await seed.service(cluster, `${prefix}-s${String(index).padStart(2, '0')}`, definition, 0, w));
  }
  const last = await seed.service(cluster, `${prefix}-task`, definition, 1, w);
  names.push(last);
  for (const name of names) await seed.settled(cluster, name, name === last ? 1 : 0);

  const first = await api.listServices(studio.endpoint, cluster, undefined, studio.signal);
  expect(first.services.length, "listServices with no token: a page of Studio's size").toBe(api.SERVICES_PAGE_SIZE);
  expect(first.nextToken, 'and a token').toBeTruthy();
  const second = await api.listServices(studio.endpoint, cluster, first.nextToken, studio.signal);
  expect(second.nextToken, 'with that token: no token').toBeUndefined();
  expect(
    sorted([...first.services, ...second.services].map((service) => service.name)),
    'and the rest: the 12 names once each',
  ).toEqual(sorted(names));

  const reported = await serviceAnswer(ctx, port, cluster, last);
  if (reported === undefined) throw new EnvError(`a direct DescribeServices gives no service ${last}`);
  const read = await api.getService(studio.endpoint, cluster, last, studio.signal);
  if (!read.found) throw new Error(`getService of ${last}: not found`);
  const service = read.service;
  const configuration = reported.networkConfiguration?.awsvpcConfiguration as Json;
  expect(
    {
      status: service.status,
      desired: service.desired,
      running: service.running,
      definition: service.definitionArn,
      deployments: service.deployments.map((deployment) => deployment.id),
      subnets: service.network?.subnets,
      publicIp: service.network?.assignPublicIp,
    },
    'getService of the last: the status, counts, definition, deployments, subnets and public IP setting the emulator reports',
  ).toEqual({
    status: reported.status,
    desired: reported.desiredCount,
    running: reported.runningCount,
    definition: reported.taskDefinition,
    deployments: (reported.deployments as Json[]).map((deployment) => deployment.id),
    subnets: configuration?.subnets,
    publicIp: configuration?.assignPublicIp,
  });
  expect(
    { desired: service.desired, running: service.running, subnets: service.network?.subnets },
    'which the Given made',
  ).toEqual({ desired: 1, running: 1, subnets: [w.subnet] });
  expect(isInstant(service.createdAt), 'its times are instants').toBe(true);

  const running = await api.listTasks(
    studio.endpoint,
    cluster,
    { desiredStatus: 'RUNNING', service: last },
    undefined,
    studio.signal,
  );
  expect(
    running.tasks.map((task) => task.id),
    "listTasks of the cluster under RUNNING with that service: the service's task alone",
  ).toEqual(await taskIdsDirect(ctx, port, cluster, 'RUNNING', last));
  expect(running.tasks.length, 'one task').toBe(1);
  const task = await api.getTask(studio.endpoint, cluster, running.tasks[0]?.id ?? '', studio.signal);
  if (!task.found) throw new Error("getTask of the service's task: not found");
  expect(api.serviceOfGroup(task.task.group), "serviceOfGroup of its group is the service's name").toBe(last);

  expect(
    await api.getService(studio.endpoint, cluster, `${prefix}-none`, studio.signal),
    'getService of a name the cluster does not hold: not found',
  ).toEqual({ found: false });
});

test('studio.ecs-request-create-update-and-delete-a-service', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-service');
  const api = await ecsApi(studio);
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const family = `${prefix}-family`;
  const one = await seed.definition(family);
  const two = await seed.definition(family);
  const { subnet, group } = await network(ctx, port);
  const name = `${prefix}-made`;
  const held = async (): Promise<Json> => {
    const service = await serviceAnswer(ctx, port, cluster, name);
    if (service === undefined) throw new EnvError(`a direct DescribeServices gives no service ${name}`);
    return service;
  };
  /** `getService`, repeated until `followsService` is false for it. */
  const settled = async (): Promise<StudioService> => {
    const found = await waitFor(STATE_BOUND_MS, async () => {
      const read = await api.getService(studio.endpoint, cluster, name, studio.signal);
      return read.found && !api.followsService(read.service) ? read.service : undefined;
    });
    if (found === undefined) throw new Error(`service ${name} was still followed after the bound`);
    return found;
  };

  const made = await api.createService(
    studio.endpoint,
    {
      cluster,
      serviceName: name,
      taskDefinition: one,
      desiredCount: 1,
      launchType: 'FARGATE',
      networkConfiguration: {
        awsvpcConfiguration: { subnets: [subnet], securityGroups: [group], assignPublicIp: 'ENABLED' },
      },
    },
    studio.signal,
  );
  expect(made, 'createService gives the name').toBe(name);
  const service = await settled();
  const reported = await held();
  expect(
    { desired: reported.desiredCount, running: reported.runningCount },
    'getService until followsService is false: the emulator reports as many running tasks as desired',
  ).toEqual({ desired: 1, running: 1 });
  expect(api.publicIpText(service.network?.assignPublicIp), 'publicIpText of it is the text of the setting given').toBe(
    'Enabled',
  );

  await api.updateService(studio.endpoint, cluster, name, { desiredCount: 2 }, studio.signal);
  const counted = await held();
  expect(
    { desired: counted.desiredCount, definition: lastPart(counted.taskDefinition as string) },
    'updateService with a count of 2 alone: the desired count 2 and the same definition',
  ).toEqual({ desired: 2, definition: one });

  await api.updateService(studio.endpoint, cluster, name, { desiredCount: 2, taskDefinition: two }, studio.signal);
  expect(
    lastPart((await held()).taskDefinition as string),
    'updateService with the count and the second revision: the emulator reports that definition',
  ).toBe(two);

  await settled();
  const before = ((await held()).deployments as Json[]).map((deployment) => deployment.id as string);
  await api.updateService(studio.endpoint, cluster, name, { desiredCount: 2, forceNewDeployment: true }, studio.signal);
  const after = ((await held()).deployments as Json[]).map((deployment) => deployment.id as string);
  expect(
    after.filter((id) => !before.includes(id)).length,
    'with the count and a forced deployment: the emulator reports a deployment newer than the one before',
  ).toBe(1);

  await api.deleteService(studio.endpoint, cluster, name, studio.signal);
  const gone = await waitFor(STATE_BOUND_MS, async () =>
    (await serviceNamesDirect(ctx, port, cluster)).includes(name) ? undefined : true,
  );
  expect(gone, 'deleteService: a direct ListServices of the cluster holds no service of that name').toBe(true);
});

// Issue 680 (test-criteria/ecs.md): the create form's network and tags, and the update dialog's network.

/**
 * The service `name` as a direct `DescribeServices` with its tags gives it. It follows a request of Studio's, so a
 * service the emulator does not hold is the check's failure.
 */
async function heldWithTags(ctx: Parameters<typeof direct>[0], port: number, cluster: string, name: string): Promise<Json> {
  const found = (
    (await direct(ctx, port, 'DescribeServices', { cluster, services: [name], include: ['TAGS'] })).services as
      | Json[]
      | undefined
  )?.[0];
  expect(found, `a direct DescribeServices holds the service ${name}`).toBeDefined();
  return found as Json;
}

test('studio.ecs-request-create-a-service-with-tags', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-stags');
  const api = await ecsApi(studio);
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const definition = await seed.definition(`${prefix}-family`);
  const { subnet, group } = await network(ctx, port);
  const name = `${prefix}-tagged`;
  const tags = { team: 'checks', stage: 'local' };

  const made = await api.createService(
    studio.endpoint,
    {
      cluster,
      serviceName: name,
      taskDefinition: definition,
      desiredCount: 0,
      launchType: 'FARGATE',
      tags: Object.entries(tags).map(([key, value]) => ({ key, value })),
      networkConfiguration: {
        awsvpcConfiguration: { subnets: [subnet], securityGroups: [group], assignPublicIp: 'ENABLED' },
      },
    },
    studio.signal,
  );
  expect(made, 'createService with the network and two tags gives the name').toBe(name);
  const held = await heldWithTags(ctx, port, cluster, name);
  expect(networkOf(held), 'the emulator reports the network').toEqual({
    subnets: [subnet],
    securityGroups: [group],
    assignPublicIp: 'ENABLED',
  });
  expect(tagsOf(held), 'and the tags').toEqual(tags);
  const read = await api.getService(studio.endpoint, cluster, name, studio.signal);
  if (!read.found) throw new Error(`getService of ${name}: not found`);
  expect(tagsRead(read.service.tags), 'getService holds the tags the page shows').toEqual(tags);
});

test('studio.ecs-request-update-a-service-network', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-snet');
  const api = await ecsApi(studio);
  const cluster = await seed.cluster(`${prefix}-cluster`);
  const definition = await seed.definition(`${prefix}-family`);
  const { subnet, other, group } = await network(ctx, port);
  const name = `${prefix}-service`;
  await direct(ctx, port, 'CreateService', {
    cluster,
    serviceName: name,
    taskDefinition: definition,
    desiredCount: 0,
    launchType: 'FARGATE',
    networkConfiguration: {
      awsvpcConfiguration: { subnets: [subnet], securityGroups: [group], assignPublicIp: 'ENABLED' },
    },
  });

  // What the dialog gives when a subnet was added: the whole network, the group and the public address as held.
  await api.updateService(
    studio.endpoint,
    cluster,
    name,
    {
      desiredCount: 0,
      networkConfiguration: {
        awsvpcConfiguration: { subnets: [subnet, other], securityGroups: [group], assignPublicIp: 'ENABLED' },
      },
    },
    studio.signal,
  );
  const widened = networkOf(await heldWithTags(ctx, port, cluster, name));
  expect(widened, 'updateService with a subnet added: both subnets, the group and the public address as sent').toEqual({
    subnets: sorted([subnet, other]),
    securityGroups: [group],
    assignPublicIp: 'ENABLED',
  });

  // What the dialog gives when only the count changed: no network.
  await api.updateService(studio.endpoint, cluster, name, { desiredCount: 1 }, studio.signal);
  const counted = await heldWithTags(ctx, port, cluster, name);
  expect(counted.desiredCount, 'updateService with a count alone: the emulator reports the count').toBe(1);
  expect(networkOf(counted), 'and the network as it was').toEqual(widened);
});
