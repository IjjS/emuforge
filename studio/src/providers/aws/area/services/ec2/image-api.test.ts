import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { createImage, deregisterImage, listImageCatalogue, registerImage } from './image-api';

const sent: Record<string, string>[] = [];
const answers: string[] = [];
const signal = new AbortController().signal;
const version = { Version: '2016-11-15' };
let port = 9950;
let endpoint: string;

function answer(action: string, body: string) {
  answers.push(
    `<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId>${body}</${action}Response>`,
  );
}

beforeEach(() => {
  sent.length = 0;
  answers.length = 0;
  endpoint = engineEndpoint(++port);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-token' });
    sent.push(Object.fromEntries(new URLSearchParams(await request.text())));
    const body = answers.shift();
    if (body === undefined) throw new Error('Unexpected request');
    return new Response(body, { status: 200, headers: { 'content-type': 'text/xml' } });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('image catalogue', () => {
  it('sends the owner, the name pattern and the token only when given', async () => {
    const scope = { ...version, Action: 'DescribeImages', MaxResults: '25' };
    const own = { 'Owner.1': 'self' };
    const named = { 'Filter.1.Name': 'name', 'Filter.1.Value.1': '*Web*' };
    for (let count = 0; count < 4; count += 1) answer('DescribeImages', '<imagesSet/>');
    await expect(listImageCatalogue(endpoint, {}, undefined, signal)).resolves.toEqual({ items: [] });
    await listImageCatalogue(endpoint, { owner: 'self' }, 'page-two', signal);
    await listImageCatalogue(endpoint, { name: '*Web*' }, undefined, signal);
    await listImageCatalogue(endpoint, { owner: 'self', name: '*Web*' }, 'page-two', signal);
    expect(sent).toEqual([
      scope,
      { ...scope, ...own, NextToken: 'page-two' },
      { ...scope, ...named },
      { ...scope, ...own, ...named, NextToken: 'page-two' },
    ]);
  });

  it('keeps what the answer gave and leaves out what it did not', async () => {
    answer(
      'DescribeImages',
      '<imagesSet><item><imageId>ami-1</imageId><name>web</name><imageState>pending</imageState><imageOwnerId>000000000000</imageOwnerId><imageOwnerAlias>amazon</imageOwnerAlias><architecture>arm64</architecture><isPublic>false</isPublic><rootDeviceType>ebs</rootDeviceType><rootDeviceName>/dev/xvda</rootDeviceName><description>made here</description><sourceInstanceId>i-1</sourceInstanceId><blockDeviceMapping><item><deviceName>/dev/sdf</deviceName><ebs><snapshotId>snap-1</snapshotId></ebs></item><item><deviceName>/dev/sdg</deviceName><ebs><volumeSize>4</volumeSize></ebs></item><item><deviceName>/dev/xvda</deviceName><ebs><snapshotId>snap-2</snapshotId></ebs></item></blockDeviceMapping><tagSet><item><key>env</key><value>dev</value></item></tagSet></item><item><imageId>ami-2</imageId><description></description></item></imagesSet><nextToken>page-two</nextToken>',
    );
    await expect(listImageCatalogue(endpoint, {}, undefined, signal)).resolves.toEqual({
      items: [
        {
          id: 'ami-1',
          name: 'web',
          state: 'pending',
          ownerId: '000000000000',
          ownerAlias: 'amazon',
          architecture: 'arm64',
          isPublic: false,
          rootDeviceType: 'ebs',
          rootDeviceName: '/dev/xvda',
          description: 'made here',
          sourceInstanceId: 'i-1',
          snapshotIds: ['snap-1', 'snap-2'],
          tags: [{ key: 'env', value: 'dev' }],
        },
        { id: 'ami-2', snapshotIds: [], tags: [] },
      ],
      next: 'page-two',
    });
  });
});

describe('image writes', () => {
  it('registers an instance store root with no mapping, and an EBS root as one mapping of the root device', async () => {
    for (const id of ['ami-1', 'ami-2', 'ami-3']) answer('RegisterImage', `<imageId>${id}</imageId>`);
    const required = { name: 'web', rootDeviceName: '/dev/sda1' };
    await expect(registerImage(endpoint, required, signal)).resolves.toBe('ami-1');
    await registerImage(endpoint, { ...required, rootVolume: { snapshotId: 'snap-1' } }, signal);
    await registerImage(
      endpoint,
      {
        ...required,
        rootVolume: { size: 9, type: 'gp3', deleteOnTermination: false },
        description: 'made here',
        architecture: 'arm64',
        virtualization: 'hvm',
        enaSupport: true,
        sriovNetSupport: 'simple',
        bootMode: 'uefi',
        imdsSupport: 'v2.0',
        tpmSupport: 'v2.0',
        tags: [
          { key: 'env', value: 'dev' },
          { key: 'keep', value: '' },
        ],
      },
      signal,
    );
    const base = { ...version, Action: 'RegisterImage', Name: 'web', RootDeviceName: '/dev/sda1' };
    const mapping = { 'BlockDeviceMapping.1.DeviceName': '/dev/sda1' };
    expect(sent).toEqual([
      base,
      { ...base, ...mapping, 'BlockDeviceMapping.1.Ebs.SnapshotId': 'snap-1' },
      {
        ...base,
        ...mapping,
        'BlockDeviceMapping.1.Ebs.VolumeSize': '9',
        'BlockDeviceMapping.1.Ebs.VolumeType': 'gp3',
        'BlockDeviceMapping.1.Ebs.DeleteOnTermination': 'false',
        Description: 'made here',
        Architecture: 'arm64',
        VirtualizationType: 'hvm',
        EnaSupport: 'true',
        SriovNetSupport: 'simple',
        BootMode: 'uefi',
        ImdsSupport: 'v2.0',
        TpmSupport: 'v2.0',
        'TagSpecification.1.ResourceType': 'image',
        'TagSpecification.1.Tag.1.Key': 'env',
        'TagSpecification.1.Tag.1.Value': 'dev',
        'TagSpecification.1.Tag.2.Key': 'keep',
        'TagSpecification.1.Tag.2.Value': '',
      },
    ]);
  });

  it('creates an image by source and name, and excludes a device with an empty NoDevice and nothing else', async () => {
    answer('CreateImage', '<imageId>ami-1</imageId>');
    answer('CreateImage', '<imageId>ami-2</imageId>');
    const required = { instanceId: 'i-1', name: 'copy' };
    await expect(createImage(endpoint, required, signal)).resolves.toBe('ami-1');
    await createImage(
      endpoint,
      {
        ...required,
        description: 'before change',
        skipReboot: true,
        devices: [
          { device: '/dev/sdf', exclude: true },
          { device: '/dev/xvda', deleteOnTermination: false },
        ],
        imageTags: [{ key: 'env', value: 'dev' }],
        snapshotTags: [{ key: 'keep', value: '' }],
      },
      signal,
    );
    const base = { ...version, Action: 'CreateImage', InstanceId: 'i-1', Name: 'copy' };
    expect(sent).toEqual([
      base,
      {
        ...base,
        Description: 'before change',
        NoReboot: 'true',
        'BlockDeviceMapping.1.DeviceName': '/dev/sdf',
        'BlockDeviceMapping.1.NoDevice': '',
        'BlockDeviceMapping.2.DeviceName': '/dev/xvda',
        'BlockDeviceMapping.2.Ebs.DeleteOnTermination': 'false',
        'TagSpecification.1.ResourceType': 'image',
        'TagSpecification.1.Tag.1.Key': 'env',
        'TagSpecification.1.Tag.1.Value': 'dev',
        'TagSpecification.2.ResourceType': 'snapshot',
        'TagSpecification.2.Tag.1.Key': 'keep',
        'TagSpecification.2.Tag.1.Value': '',
      },
    ]);
  });

  it('deregisters by image ID alone', async () => {
    answer('DeregisterImage', '<return>true</return>');
    await deregisterImage(endpoint, 'ami-1', signal);
    expect(sent).toEqual([{ ...version, Action: 'DeregisterImage', ImageId: 'ami-1' }]);
  });

  it('fails when an accepted write names no image', async () => {
    answer('RegisterImage', '');
    answer('CreateImage', '');
    await expect(registerImage(endpoint, { name: 'web', rootDeviceName: '/dev/xvda' }, signal)).rejects.toThrow();
    await expect(createImage(endpoint, { instanceId: 'i-1', name: 'copy' }, signal)).rejects.toThrow();
  });
});
