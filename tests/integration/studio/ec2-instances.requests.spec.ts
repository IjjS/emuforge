// Request checks of EC2's instances (issue 740, test-criteria.md, "Request scenarios of EC2"): the request functions
// the instance screens call, each with the input its caller gives it, and the emulator asked directly what it holds.
// A state, a zone and an address are read from the emulator in the run; an instance is waited for by asking the
// emulator directly until Studio's own `stateKind` gives the kind of a thing at rest for the state it reports.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { instanceDirect, type DirectInstance } from './services/ec2/ec2';
import {
  attributeDirect,
  ec2Api,
  held,
  idNotHeld,
  instanceAtRest,
  instanceProfileDirect,
  makeProfile,
  Network,
  ownInstances,
  record,
  seeded,
  type Api,
  type InstanceAction,
  type StudioInstance,
} from './services/ec2/ec2-requests';

const ACTIONS: readonly InstanceAction[] = ['start', 'stop', 'reboot', 'terminate'];

/** What a row of Studio's and the direct answer both say of an instance. */
function rowOf(instance: StudioInstance) {
  return {
    id: instance.id,
    name: record(instance.tags).Name,
    state: instance.state,
    type: instance.type,
    zone: instance.zone,
    privateIp: instance.privateIp,
    publicIp: instance.publicIp,
  };
}

function rowOfDirect(instance: DirectInstance) {
  return {
    id: instance.id,
    name: instance.tags.Name,
    state: instance.state,
    type: instance.type,
    zone: instance.zone,
    privateIp: instance.privateIp,
    publicIp: instance.publicIp,
  };
}

/** Every page of `listInstances` with `filters`. */
async function everyInstance(
  api: Api,
  endpoint: string,
  filters: { state?: string; name?: string },
  signal: AbortSignal,
) {
  const found: StudioInstance[] = [];
  let token: string | undefined;
  for (let pages = 0; pages < 400; pages++) {
    const page = await api.listInstances(endpoint, filters, token, signal);
    found.push(...page.instances);
    token = page.nextToken;
    if (token === undefined) return found;
  }
  throw new Error('listInstances gave a next token for 400 pages');
}

/** The actions Studio's `availability` allows for what `getInstance` gives of `id`, and that state. */
async function allowed(api: Api, endpoint: string, id: string, signal: AbortSignal) {
  const read = await api.getInstance(endpoint, id, signal);
  if (!read.found) throw new Error(`getInstance of ${id}: not found`);
  return {
    actions: ACTIONS.filter((action) => api.availability(action, read.instance.state).available),
    state: read.instance.state,
  };
}

test('studio.ec2-request-list-and-read-instances', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = await seeded(ctx, 'rqlist');
  const api = await ec2Api(studio);
  const key = await seed.keyPair(`${prefix}-key`);
  const group = await seed.group(`${prefix}-g`, `G ${prefix}`);
  // Two names that differ only by one space against two.
  const one = `${prefix}-n a`;
  const two = `${prefix}-n  a`;
  const a = await seed.instance({ name: one, keyName: key, groupIds: [group], tags: { Team: 'checks' } });
  const b = await seed.instance({ name: two });
  await seed.stop(b);
  const directA = await instanceAtRest(ctx, port, api, a);
  const directB = await instanceAtRest(ctx, port, api, b);

  // listInstances with no filter, read to its end.
  const all = await everyInstance(api, studio.endpoint, {}, studio.signal);
  for (const direct of [directA, directB]) {
    const row = all.filter((each) => each.id === direct.id);
    expect(row.length, `listInstances with no filter holds ${direct.id} once`).toBe(1);
    expect(rowOf(row[0]!), `the row of ${direct.id} as the emulator reports it`).toEqual(rowOfDirect(direct));
  }

  // With the prefix as name; with the state of the second.
  const named = await everyInstance(api, studio.endpoint, { name: prefix }, studio.signal);
  expect(named.map((each) => each.id).sort(), 'listInstances with the prefix as name: the two alone').toEqual(
    [a, b].sort(),
  );
  expect(
    Object.fromEntries(named.map((each) => [each.id, record(each.tags).Name])),
    'each name as the emulator holds it',
  ).toEqual({ [a]: directA.tags.Name, [b]: directB.tags.Name });
  expect(directA.tags.Name === directB.tags.Name, 'the emulator holds two names').toBe(false);
  const inState = (await everyInstance(api, studio.endpoint, { state: directB.state }, studio.signal)).map(
    (each) => each.id,
  );
  expect(inState, "listInstances with the second's state holds the second").toContain(b);
  expect(inState, "listInstances with the second's state does not hold the first").not.toContain(a);

  // getInstance of the first.
  const read = await api.getInstance(studio.endpoint, a, studio.signal);
  if (!read.found) throw new Error(`getInstance of ${a}: not found`);
  expect(
    {
      imageId: read.instance.imageId,
      keyName: read.instance.keyName,
      subnetId: read.instance.subnetId,
      vpcId: read.instance.vpcId,
      groups: read.instance.groups.map((each) => each.id).sort(),
      tags: record(read.instance.tags),
      volumes: read.instance.volumes.map((each) => [each.device, each.volumeId]),
    },
    'getInstance of the first, as the emulator reports it',
  ).toEqual({
    imageId: directA.imageId,
    keyName: directA.keyName,
    subnetId: directA.subnetId,
    vpcId: directA.vpcId,
    groups: directA.groups.map((each) => each.id).sort(),
    tags: directA.tags,
    volumes: directA.volumes.map((each) => [each.device, each.volumeId]),
  });
  expect(read.instance.keyName, 'the key pair of the Given').toBe(key);
  expect(
    read.instance.groups.map((each) => each.id),
    'the security group of the Given',
  ).toEqual([group]);

  // stateKind and availability of the two reads (M3, M9).
  const first = await allowed(api, studio.endpoint, a, studio.signal);
  const second = await allowed(api, studio.endpoint, b, studio.signal);
  const kinds = [api.stateKind(first.state), api.stateKind(second.state)];
  expect(kinds.includes(undefined), 'stateKind knows both states').toBe(false);
  expect(kinds.includes('in-progress'), 'both are kinds at rest').toBe(false);
  expect(kinds[0] === kinds[1], 'the two kinds differ').toBe(false);
  expect(
    first.actions.filter((action) => action !== 'terminate'),
    'the first: stopping and rebooting, not starting',
  ).toEqual(['stop', 'reboot']);
  expect(
    second.actions.filter((action) => action !== 'terminate'),
    'the second: starting alone of the three',
  ).toEqual(['start']);

  // A well-formed ID not held.
  const absent = idNotHeld('i');
  expect(await instanceDirect(ctx, port, absent), 'the emulator holds no instance of the ID').toBeNull();
  expect(await api.getInstance(studio.endpoint, absent, studio.signal), 'getInstance of an ID not held').toEqual({
    found: false,
  });
});

test('studio.ec2-request-launch-and-act-on-an-instance', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const network = new Network(ctx, ctx.emulatorPort);
  const { port, prefix, seed, world } = await seeded(ctx, 'rqlaunch');
  const api = await ec2Api(studio);
  const launched = ownInstances(ctx, port, api);
  const key = await seed.keyPair(`${prefix}-key`);
  const vpc = await network.vpc('10.83.0.0/16', `${prefix}-vpc`);
  const subnet = await network.subnet(vpc, '10.83.1.0/24');
  const group = await seed.group(`${prefix}-g`, `G ${prefix}`, vpc);
  const profile = `${prefix}-prof`;
  const profileArn = await makeProfile(ctx, port, profile);

  // The image and the type, read as the launch form reads them.
  const images = await api.listImageChoices(studio.endpoint, world.image.name, undefined, studio.signal);
  const image = images.choices.find((each) => each.id === world.image.id) ?? images.choices[0];
  if (image === undefined) throw new EnvError(`listImageChoices with ${world.image.name} gives no image`);
  const types = await api.listInstanceTypeChoices(studio.endpoint, world.type, undefined, studio.signal);
  const type = types.choices.find((each) => each.type === world.type) ?? types.choices[0];
  if (type === undefined) throw new EnvError(`listInstanceTypeChoices with ${world.type} gives no type`);

  // The image and the type alone.
  const bare = await api.launchInstance(studio.endpoint, { imageId: image.id, instanceType: type.type }, studio.signal);
  launched.push(bare);
  const directBare = await instanceAtRest(ctx, port, api, bare);
  expect(
    { imageId: directBare.imageId, type: directBare.type },
    'the instance launched with the image and the type alone, directly',
  ).toEqual({ imageId: image.id, type: type.type });

  // Everything the form can send.
  const userData = '#!/bin/sh\necho checks\n';
  const id = await api.launchInstance(
    studio.endpoint,
    {
      imageId: image.id,
      instanceType: type.type,
      name: `${prefix}-full`,
      keyName: key,
      subnetId: subnet,
      securityGroupIds: [group],
      instanceProfileName: profile,
      userData,
      tags: [{ key: 'Team', value: 'checks' }],
    },
    studio.signal,
  );
  launched.push(id);
  const made = await instanceAtRest(ctx, port, api, id);
  expect(
    {
      tags: made.tags,
      keyName: made.keyName,
      subnetId: made.subnetId,
      vpcId: made.vpcId,
      groups: made.groups.map((each) => each.id),
      profile: await instanceProfileDirect(ctx, port, id),
    },
    'the instance launched with everything, directly',
  ).toEqual({
    tags: { Name: `${prefix}-full`, Team: 'checks' },
    keyName: key,
    subnetId: subnet,
    vpcId: vpc,
    groups: [group],
    profile: profileArn,
  });
  expect(
    await api.getInstanceUserData(studio.endpoint, id, studio.signal),
    'getInstanceUserData gives the text sent',
  ).toEqual({
    kind: 'text',
    text: userData,
  });

  // Stop, start, reboot (M9).
  const three = (actions: InstanceAction[]) => actions.filter((action) => action !== 'terminate');
  const atFirst = await allowed(api, studio.endpoint, id, studio.signal);
  await api.actOnInstance(studio.endpoint, 'stop', id, studio.signal);
  const stopped = await instanceAtRest(ctx, port, api, id, made.state);
  const afterStop = await allowed(api, studio.endpoint, id, studio.signal);
  expect(afterStop.state, 'getInstance gives the state the emulator reports after the stop').toBe(stopped.state);
  expect(three(afterStop.actions), 'after the stop: starting alone of the three').toEqual(['start']);
  await api.actOnInstance(studio.endpoint, 'start', id, studio.signal);
  await instanceAtRest(ctx, port, api, id, stopped.state);
  expect(await allowed(api, studio.endpoint, id, studio.signal), 'after the start: as after the launch').toEqual(
    atFirst,
  );
  await api.actOnInstance(studio.endpoint, 'reboot', id, studio.signal);
  await instanceAtRest(ctx, port, api, id);
  expect(await allowed(api, studio.endpoint, id, studio.signal), 'after the reboot: the same').toEqual(atFirst);

  // Terminate.
  await api.actOnInstance(studio.endpoint, 'terminate', id, studio.signal);
  const ended = await instanceAtRest(ctx, port, api, id, atFirst.state);
  const afterEnd = await allowed(api, studio.endpoint, id, studio.signal);
  expect(afterEnd.actions, 'after the termination availability allows nothing').toEqual([]);
  expect(afterEnd.state, 'getInstance gives the state the emulator reports').toBe(ended.state);
});

test('studio.ec2-request-change-an-instance', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = await seeded(ctx, 'rqchange');
  const api = await ec2Api(studio);
  const g1 = await seed.group(`${prefix}-g1`, `G1 ${prefix}`);
  const g2 = await seed.group(`${prefix}-g2`, `G2 ${prefix}`);
  const id = await seed.instance({ name: `${prefix}-i`, groupIds: [g1] });
  await seed.stop(id);
  const before = await instanceAtRest(ctx, port, api, id);
  if (before.zone === undefined) throw new EnvError(`the emulator reports no zone of ${id}`);
  const offered = [...(await api.listInstanceTypeOfferings(studio.endpoint, before.zone, studio.signal))].sort();
  const other =
    offered.find((each) => each !== before.type && each.startsWith('t3.')) ??
    offered.find((each) => each !== before.type);
  if (other === undefined)
    throw new EnvError(`listInstanceTypeOfferings of ${before.zone} gives no other type than ${before.type}`);

  await api.modifyInstanceAttribute(studio.endpoint, id, { kind: 'type', type: other }, studio.signal);
  expect((await held(ctx, port, id)).type, 'the type, directly').toBe(other);

  await api.modifyInstanceAttribute(studio.endpoint, id, { kind: 'groups', groupIds: [g1, g2] }, studio.signal);
  expect((await held(ctx, port, id)).groups.map((each) => each.id).sort(), 'the two groups, directly').toEqual(
    [g1, g2].sort(),
  );

  // Termination protection (M1).
  await api.modifyInstanceAttribute(studio.endpoint, id, { kind: 'protection', enabled: true }, studio.signal);
  expect(await api.getTerminationProtection(studio.endpoint, id, studio.signal), 'getTerminationProtection, on').toBe(
    true,
  );
  expect(await attributeDirect(ctx, port, id, 'disableApiTermination'), 'protection on, directly').toBe('true');
  await api.modifyInstanceAttribute(studio.endpoint, id, { kind: 'protection', enabled: false }, studio.signal);
  expect(await api.getTerminationProtection(studio.endpoint, id, studio.signal), 'getTerminationProtection, off').toBe(
    false,
  );
  expect(await attributeDirect(ctx, port, id, 'disableApiTermination'), 'protection off, directly').toBe('false');

  // A tag put, then deleted.
  await api.changeInstanceContent(
    studio.endpoint,
    id,
    { kind: 'put-tag', tag: { key: 'Stage', value: 'checks' } },
    studio.signal,
  );
  expect((await held(ctx, port, id)).tags.Stage, 'the tag put, directly').toBe('checks');
  await api.changeInstanceContent(studio.endpoint, id, { kind: 'delete-tag', key: 'Stage' }, studio.signal);
  expect('Stage' in (await held(ctx, port, id)).tags, 'the tag deleted, directly').toBe(false);

  // User data of several lines.
  const text = '#!/bin/sh\necho one\necho two\n';
  await api.changeInstanceContent(studio.endpoint, id, { kind: 'user-data', text }, studio.signal);
  expect(
    await api.getInstanceUserData(studio.endpoint, id, studio.signal),
    'getInstanceUserData gives the text',
  ).toEqual({
    kind: 'text',
    text,
  });
  const direct = await attributeDirect(ctx, port, id, 'userData');
  expect(Buffer.from(direct ?? '', 'base64').toString('utf8'), 'the bytes the emulator holds').toBe(text);
});
