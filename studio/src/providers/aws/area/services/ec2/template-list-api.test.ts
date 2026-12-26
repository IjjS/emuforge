import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { getDefaultTemplateVersion, launchFromTemplate } from './template-launch-api';
import { deleteLaunchTemplate, listLaunchTemplates } from './template-list-api';

const sent: Record<string, string>[] = [];
const answers: string[] = [];
const signal = new AbortController().signal;
const VERSION = '2016-11-15';
let port = 9850;
let endpoint: string;

function answer(action: string, body: string) {
  answers.push(`<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${body}</${action}Response>`);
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

it('lists templates by the returned token and keeps the default apart from the latest version', async () => {
  answer(
    'DescribeLaunchTemplates',
    `<launchTemplates><item><launchTemplateId>lt-1</launchTemplateId><launchTemplateName>web</launchTemplateName>
     <createTime>2026-12-26T06:05:50.000Z</createTime><defaultVersionNumber>1</defaultVersionNumber>
     <latestVersionNumber>3</latestVersionNumber><tagSet><item><key>Team</key><value>Web</value></item></tagSet>
     </item></launchTemplates><nextToken>page-two</nextToken>`,
  );
  answer(
    'DescribeLaunchTemplates',
    '<launchTemplates><item><launchTemplateId>lt-2</launchTemplateId></item></launchTemplates>',
  );
  const first = await listLaunchTemplates(endpoint, undefined, signal);
  const second = await listLaunchTemplates(endpoint, first.next, signal);

  expect(sent).toEqual([
    { Action: 'DescribeLaunchTemplates', Version: VERSION, MaxResults: '25' },
    { Action: 'DescribeLaunchTemplates', Version: VERSION, MaxResults: '25', NextToken: 'page-two' },
  ]);
  expect(first).toEqual({
    items: [
      {
        id: 'lt-1',
        name: 'web',
        defaultVersion: 1,
        latestVersion: 3,
        createdAt: new Date('2026-12-26T06:05:50.000Z'),
        tags: [{ key: 'Team', value: 'Web' }],
      },
    ],
    next: 'page-two',
  });
  expect(second).toEqual({ items: [{ id: 'lt-2', tags: [] }] });
});

it('deletes by ID alone', async () => {
  answer('DeleteLaunchTemplate', '<launchTemplate><launchTemplateId>lt-1</launchTemplateId></launchTemplate>');
  await deleteLaunchTemplate(endpoint, 'lt-1', signal);
  expect(sent).toEqual([{ Action: 'DeleteLaunchTemplate', Version: VERSION, LaunchTemplateId: 'lt-1' }]);
});

it('reads the default version by ID and leaves out what it does not hold', async () => {
  const versions = (fields: string, data: string) =>
    `<launchTemplateVersionSet><item><launchTemplateId>lt-1</launchTemplateId>${fields}<launchTemplateData>${data}</launchTemplateData></item></launchTemplateVersionSet>`;
  answer(
    'DescribeLaunchTemplateVersions',
    versions(
      '<versionNumber>2</versionNumber><versionDescription>stable</versionDescription>',
      '<imageId>ami-1</imageId><instanceType>t3.micro</instanceType>',
    ),
  );
  answer('DescribeLaunchTemplateVersions', versions('<versionNumber>1</versionNumber>', ''));

  await expect(getDefaultTemplateVersion(endpoint, 'lt-1', signal)).resolves.toEqual({
    number: 2,
    description: 'stable',
    imageId: 'ami-1',
    instanceType: 't3.micro',
  });
  await expect(getDefaultTemplateVersion(endpoint, 'lt-1', signal)).resolves.toEqual({ number: 1 });
  expect(sent[0]).toEqual({
    Action: 'DescribeLaunchTemplateVersions',
    Version: VERSION,
    LaunchTemplateId: 'lt-1',
    'LaunchTemplateVersion.1': '$Default',
  });
});

it('launches one instance with the template ID and no version or setting', async () => {
  answer('RunInstances', '<instancesSet><item><instanceId>i-1</instanceId></item></instancesSet>');
  await expect(launchFromTemplate(endpoint, 'lt-1', signal)).resolves.toBe('i-1');
  expect(sent).toEqual([
    {
      Action: 'RunInstances',
      Version: VERSION,
      'LaunchTemplate.LaunchTemplateId': 'lt-1',
      MinCount: '1',
      MaxCount: '1',
      // The SDK adds its idempotency token to every launch.
      ClientToken: expect.any(String),
    },
  ]);
});
