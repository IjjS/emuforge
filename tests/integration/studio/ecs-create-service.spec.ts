import { expect, startStack, test } from './support';
import { EnvError } from './support/check';
import { ACTION, addressOf } from './support/frame';
import { checkPrefix } from './support/service-screens';
import { CREATE, enterForm, expectService, groupPicker, input, network, publicIpInput, tokens } from './services/ecs/create-service';
import {
  button, chooseInMultiselect, chooseOption, clusterPath, ecs, EcsSeeded,
  errorOf, expectFlash, field, selectOf, serviceNamesDirect,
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
