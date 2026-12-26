import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import {
  createLaunchTemplate,
  listTemplateVpcs,
  typeFitsTemplate,
  type NewLaunchTemplate,
} from './template-create-api';

const VERSION = '2016-11-15';
const sent: Record<string, string>[] = [];
const answers: string[] = [];
const signal = new AbortController().signal;
let port = 9870;
let endpoint: string;

function answer(action: string, body: string) {
  answers.push(`<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${body}</${action}Response>`);
}

const CREATED = '<launchTemplate><launchTemplateId>lt-1</launchTemplateId></launchTemplate>';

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

/** The members of the request for `template`, without what every such request carries. */
async function requestOf(template: Omit<NewLaunchTemplate, 'name' | 'imageId'>): Promise<Record<string, string>> {
  answer('CreateLaunchTemplate', CREATED);
  await expect(createLaunchTemplate(endpoint, { name: 'web', imageId: 'ami-1', ...template }, signal)).resolves.toEqual(
    { id: 'lt-1', warnings: [] },
  );
  const { ClientToken, ...request } = sent.at(-1) ?? {};
  expect(ClientToken).toEqual(expect.any(String));
  expect(request).toMatchObject({
    Action: 'CreateLaunchTemplate',
    Version: VERSION,
    LaunchTemplateName: 'web',
    'LaunchTemplateData.ImageId': 'ami-1',
  });
  return Object.fromEntries(
    Object.entries(request)
      .filter(([key]) => !['Action', 'Version', 'LaunchTemplateName', 'LaunchTemplateData.ImageId'].includes(key))
      .map(([key, value]) => [key.replace('LaunchTemplateData.', ''), value]),
  );
}

it('sends a name and an image alone, and no empty structure', async () => {
  await expect(requestOf({})).resolves.toEqual({});
  await expect(
    requestOf({ securityGroupIds: [], instanceTags: [], volumeTags: [], templateTags: [], userData: '' }),
  ).resolves.toEqual({});
});

it('sends groups, zone and tenancy of the default network', async () => {
  await expect(
    requestOf({ securityGroupIds: ['sg-1', 'sg-2'], zone: 'us-east-1b', tenancy: 'dedicated' }),
  ).resolves.toEqual({
    'SecurityGroupId.1': 'sg-1',
    'SecurityGroupId.2': 'sg-2',
    'Placement.AvailabilityZone': 'us-east-1b',
    'Placement.Tenancy': 'dedicated',
  });
});

it('sends one primary interface in place of the default network, with the public IP only when it is false', async () => {
  const stale = { securityGroupIds: ['sg-old'], zone: 'us-east-1a' };
  await expect(requestOf({ ...stale, networkInterface: { subnetId: 'subnet-1' } })).resolves.toEqual({
    'NetworkInterface.1.DeviceIndex': '0',
    'NetworkInterface.1.SubnetId': 'subnet-1',
  });
  await expect(
    requestOf({
      networkInterface: { subnetId: 'subnet-1', securityGroupIds: ['sg-1', 'sg-2'], associatePublicIp: false },
      tenancy: 'default',
    }),
  ).resolves.toEqual({
    'NetworkInterface.1.DeviceIndex': '0',
    'NetworkInterface.1.SubnetId': 'subnet-1',
    'NetworkInterface.1.SecurityGroupId.1': 'sg-1',
    'NetworkInterface.1.SecurityGroupId.2': 'sg-2',
    'NetworkInterface.1.AssociatePublicIpAddress': 'false',
    'Placement.Tenancy': 'default',
  });
});

it('encodes user data once as UTF-8 and sends each set of tags to its own target', async () => {
  const request = await requestOf({
    versionDescription: 'first',
    userData: 'echo "안녕 ✓"\n',
    templateTags: [{ key: 'team', value: 'web' }],
    instanceTags: [
      { key: 'Name', value: '' },
      { key: 'env', value: 'dev' },
    ],
    volumeTags: [{ key: 'disk', value: 'root' }],
  });
  const { UserData = '', ...rest } = request;
  expect(new TextDecoder().decode(Uint8Array.from(atob(UserData), (each) => each.charCodeAt(0)))).toBe(
    'echo "안녕 ✓"\n',
  );
  expect(rest).toEqual({
    VersionDescription: 'first',
    'TagSpecification.1.ResourceType': 'launch-template',
    'TagSpecification.1.Tag.1.Key': 'team',
    'TagSpecification.1.Tag.1.Value': 'web',
    'TagSpecification.1.ResourceType.instance': undefined,
  });
});

it('sends every other setting in its own structure, explicit false included', async () => {
  await expect(
    requestOf({
      instanceType: 't3.micro',
      keyName: 'deploy',
      instanceProfileName: 'app',
      terminationProtection: false,
      stopProtection: false,
      shutdownBehavior: 'stop',
      monitoring: false,
      ebsOptimized: false,
      metadataTokens: 'required',
      metadataHopLimit: 3,
      metadataTags: 'enabled',
      cpuCredits: 'standard',
      cpuOptions: { coreCount: 1, threadsPerCore: 2 },
      marketType: 'spot',
      enclave: true,
      autoRecovery: 'disabled',
      hostnameType: 'resource-name',
      capacityReservationPreference: 'none',
    }),
  ).resolves.toEqual({
    InstanceType: 't3.micro',
    KeyName: 'deploy',
    'IamInstanceProfile.Name': 'app',
    DisableApiTermination: 'false',
    DisableApiStop: 'false',
    InstanceInitiatedShutdownBehavior: 'stop',
    'Monitoring.Enabled': 'false',
    EbsOptimized: 'false',
    'MetadataOptions.HttpTokens': 'required',
    'MetadataOptions.HttpPutResponseHopLimit': '3',
    'MetadataOptions.InstanceMetadataTags': 'enabled',
    'CreditSpecification.CpuCredits': 'standard',
    'CpuOptions.CoreCount': '1',
    'CpuOptions.ThreadsPerCore': '2',
    'InstanceMarketOptions.MarketType': 'spot',
    'EnclaveOptions.Enabled': 'true',
    'MaintenanceOptions.AutoRecovery': 'disabled',
    'PrivateDnsNameOptions.HostnameType': 'resource-name',
    'CapacityReservationSpecification.CapacityReservationPreference': 'none',
  });
});

it('answers the ID with each warning, and refuses an answer without an ID', async () => {
  answer(
    'CreateLaunchTemplate',
    `${CREATED}<warning><errorSet><item><code>Missing.Profile</code><message>app is gone</message></item>
     <item><message>check it</message></item><item/></errorSet></warning>`,
  );
  await expect(createLaunchTemplate(endpoint, { name: 'web', imageId: 'ami-1' }, signal)).resolves.toEqual({
    id: 'lt-1',
    warnings: [{ code: 'Missing.Profile', message: 'app is gone' }, { message: 'check it' }],
  });
  answer('CreateLaunchTemplate', '');
  await expect(createLaunchTemplate(endpoint, { name: 'web', imageId: 'ami-1' }, signal)).rejects.toThrow(
    'CreateLaunchTemplate returned no launch template ID.',
  );
});

it('reads every VPC a page at a time with its block and state', async () => {
  answer(
    'DescribeVpcs',
    `<vpcSet><item><vpcId>vpc-1</vpcId><cidrBlock>10.0.0.0/16</cidrBlock><state>available</state></item></vpcSet>
     <nextToken>page-two</nextToken>`,
  );
  answer('DescribeVpcs', '<vpcSet><item><vpcId>vpc-2</vpcId></item></vpcSet>');
  await expect(listTemplateVpcs(endpoint, undefined, signal)).resolves.toEqual({
    choices: [{ id: 'vpc-1', cidr: '10.0.0.0/16', state: 'available' }],
    nextToken: 'page-two',
  });
  await expect(listTemplateVpcs(endpoint, 'page-two', signal)).resolves.toEqual({ choices: [{ id: 'vpc-2' }] });
  expect(sent).toEqual([
    { Action: 'DescribeVpcs', Version: VERSION, MaxResults: '50' },
    { Action: 'DescribeVpcs', Version: VERSION, MaxResults: '50', NextToken: 'page-two' },
  ]);
});

it('fits a type by the image’s architecture and the zone’s offerings, each only when known', () => {
  const type = { type: 't3.micro', architectures: ['i386', 'x86_64'] };
  expect(typeFitsTemplate(type, {})).toBe(true);
  expect(typeFitsTemplate(type, { architecture: 'x86_64' })).toBe(true);
  expect(typeFitsTemplate(type, { architecture: 'arm64' })).toBe(false);
  expect(typeFitsTemplate(type, { architecture: 'x86_64', offerings: new Set(['t3.micro']) })).toBe(true);
  expect(typeFitsTemplate(type, { architecture: 'x86_64', offerings: new Set(['t4g.micro']) })).toBe(false);
  expect(typeFitsTemplate(type, { architecture: 'arm64', offerings: new Set(['t3.micro']) })).toBe(false);
});
