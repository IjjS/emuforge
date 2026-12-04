import { expect, startStack, test } from './support';
import { EnvError } from './support/check';
import { ACTION, addressOf, heading } from './support/frame';
import { addTag, formField, openMultiselect } from './support/form-choices';
import { MadeNetwork } from './support/made-network';
import { checkPrefix } from './support/service-screens';
import { CREATE, enterForm, expectService, groupPicker, input, network, publicIpInput, tokens } from './services/ecs/create-service';
import {
  button, chooseInMultiselect, chooseOption, clusterPath, ecs, EcsSeeded,
  errorOf, expectFlash, field, lastPart, selectOf, serviceNamesDirect, servicePath,
} from './services/ecs/ecs';

test('studio.ecs-create-service-keeps-input-on-duplicate-name', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const { emulatorPort: port } = await startStack(ctx);
  const prefix = checkPrefix(ctx, 'ecsdup');
  const seed = new EcsSeeded(ctx, port, prefix);
  const cluster = await seed.cluster(prefix + '-cluster');
  const family = prefix + '-family';
  const original = await seed.definition(family);
  const revision = await seed.definition(family);
  const { subnet, other, group } = await network(ctx, port);
  const name = prefix + '-service';
  const seeded = await ecs(ctx, port, 'CreateService', {
    cluster, serviceName: name, taskDefinition: original, desiredCount: 1, launchType: 'FARGATE',
    networkConfiguration: { awsvpcConfiguration: { subnets: [subnet], securityGroups: [group], assignPublicIp: 'ENABLED' } },
  });
  expect(seeded.status).toBe(200);
  const main = await enterForm(page, cluster, name);
  await input(main, 'Service name').fill(name, ACTION);
  await chooseOption(field(main, 'Task definition family'), family);
  await expect(selectOf(field(main, 'Revision'))).toContainText(revision);
  await input(main, 'Desired tasks').fill('0', ACTION);
  await chooseInMultiselect(field(main, 'Subnets'), other);
  const publicIp = publicIpInput(main);
  await publicIp.uncheck(ACTION);
  // What the emulator answers the form's own request, asked directly: a refusal, which makes nothing. Its code and
  // message are the emulator's, read here and never written in the check (issue 740, R2).
  const refused = await ecs(ctx, port, 'CreateService', {
    cluster, serviceName: name, taskDefinition: revision, desiredCount: 0, launchType: 'FARGATE',
    networkConfiguration: { awsvpcConfiguration: { subnets: [other], assignPublicIp: 'DISABLED' } },
  });
  if (refused.code === null || refused.message === null) {
    throw new EnvError('the emulator did not refuse a direct CreateService of the held name with a code and a message');
  }
  await button(main, CREATE).click(ACTION);

  await expectFlash(page, 'error', 'The emulator did not create the service.', refused.code, refused.message);
  // Studio's own message under the name field (create-service-page.tsx, RENAME_SERVICE).
  await expect(errorOf(field(main, 'Service name'))).toContainText('Choose a different service name.');
  await expect(page).toHaveURL(addressOf(clusterPath(cluster) + '/services/create'));
  await expect(input(main, 'Service name')).toHaveValue(name);
  await expect(selectOf(field(main, 'Task definition family'))).toContainText(family);
  await expect(selectOf(field(main, 'Revision'))).toContainText(revision);
  await expect(input(main, 'Desired tasks')).toHaveValue('0');
  await expect(tokens(main, 'Subnets')).toHaveCount(1);
  await expect(tokens(main, 'Subnets')).toContainText(other);
  await expect(groupPicker(main)).toBeVisible();
  await expect(tokens(main, 'Security groups')).toHaveCount(0);
  await expect(publicIp).not.toBeChecked();
  expect(await serviceNamesDirect(ctx, port, cluster)).toEqual([name]);
  await expectService(ctx, port, cluster, name, original, 1, subnet, group);
});

// Issue 680 (test-criteria/ecs.md): the form chooses the revision, the subnets and the groups from what the emulator
// holds, and narrows the network to the VPC of the first subnet.
test('studio.ecs-create-service-with-what-was-chosen', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const { emulatorPort: port } = await startStack(ctx);
  const prefix = checkPrefix(ctx, 'ecschosen');
  // The two VPCs are made before the seed, so they go after the service placed in the first.
  const first = await MadeNetwork.make(ctx, port, `${prefix}-first`, 90, 2);
  const second = await MadeNetwork.make(ctx, port, `${prefix}-second`, 91, 1);
  const seed = new EcsSeeded(ctx, port, prefix);
  const cluster = await seed.cluster(prefix + '-cluster');
  const family = prefix + '-family';
  const revision = await seed.definition(family);
  await seed.definition(family);
  const [subnet, sibling] = first.subnetIds as [string, string];
  const foreign = second.subnetIds[0] as string;
  const name = prefix + '-service';

  const main = await enterForm(page, cluster);
  await input(main, 'Service name').fill(name, ACTION);
  await chooseOption(field(main, 'Task definition family'), family);
  await chooseOption(field(main, 'Revision'), revision);
  await expect(selectOf(field(main, 'Revision'))).toContainText(revision);
  await input(main, 'Desired tasks').fill('0', ACTION);

  // A subnet of the first VPC chosen: its other subnet and its group are offered, the second VPC's are not.
  const subnets = await openMultiselect(formField(main, 'Subnets'));
  await subnets.loadUntil(subnet);
  await subnets.choose(subnet);
  await expect(tokens(main, 'Subnets')).toHaveCount(1);
  await subnets.expectOption(sibling);
  await subnets.readToEnd();
  await subnets.expectNone(foreign);
  await subnets.close();
  const groups = await openMultiselect(formField(main, 'Security groups'));
  await groups.expectOption(first.groupId);
  await groups.readToEnd();
  await groups.expectNone(second.groupId);

  // The group, the name, a count of 0 and one tag: the service is created.
  await groups.choose(first.groupId);
  await expect(tokens(main, 'Security groups')).toHaveCount(1);
  await groups.close();
  await addTag(main, 'team', 'checks');
  await button(main, CREATE).click(ACTION);

  await expect(page).toHaveURL(addressOf(servicePath(cluster, name)));
  await expectFlash(page, 'success', `Service ${name} created.`);
  await expect(heading(page, name), 'Studio shows the service').toBeVisible();
  const reported = await ecs(ctx, port, 'DescribeServices', { cluster, services: [name], include: ['TAGS'] });
  expect(reported.status).toBe(200);
  expect(reported.json.services, 'the emulator reports the service').toHaveLength(1);
  const service = reported.json.services[0];
  expect(lastPart(service.taskDefinition), 'with that revision').toBe(revision);
  expect(service.networkConfiguration.awsvpcConfiguration, 'that subnet and that group').toMatchObject({
    subnets: [subnet],
    securityGroups: [first.groupId],
  });
  expect(service.tags, 'and the tag').toEqual([{ key: 'team', value: 'checks' }]);
});
