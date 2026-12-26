import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { listInstanceSources } from './instance-source-api';

const sent: Record<string, string>[] = [];
const answers: string[] = [];
const signal = new AbortController().signal;
let port = 9800;
let endpoint: string;

function answer(reservations: string, token = '') {
  answers.push(
    `<DescribeInstancesResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><reservationSet>${reservations}</reservationSet>${token}</DescribeInstancesResponse>`,
  );
}

beforeEach(() => {
  sent.length = 0;
  answers.length = 0;
  endpoint = engineEndpoint(++port);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return Response.json({ token: 'test-token' });
    }
    sent.push(Object.fromEntries(new URLSearchParams(await request.text())));
    const reply = answers.shift();
    if (reply === undefined) throw new Error('Unexpected request');
    return new Response(reply, { headers: { 'content-type': 'text/xml' } });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('reads every instance a page at a time, with its root device wherever it stands among the devices', async () => {
  answer(
    `<item><instancesSet><item><instanceId>i-1</instanceId><instanceType>t3.micro</instanceType>
      <instanceState><code>16</code><name>running</name></instanceState>
      <ipAddress>3.0.0.1</ipAddress><privateIpAddress>172.31.0.4</privateIpAddress>
      <rootDeviceName>/dev/xvda</rootDeviceName>
      <blockDeviceMapping>
        <item><deviceName>/dev/sdf</deviceName><ebs><volumeId>vol-2</volumeId></ebs></item>
        <item><deviceName>/dev/xvda</deviceName><ebs><volumeId>vol-1</volumeId></ebs></item>
      </blockDeviceMapping>
      <tagSet><item><key>Name</key><value>web</value></item></tagSet></item></instancesSet></item>`,
    '<nextToken>page-two</nextToken>',
  );
  answer('<item><instancesSet><item><instanceId>i-2</instanceId></item><item></item></instancesSet></item>');
  const first = await listInstanceSources(endpoint, undefined, signal);
  const second = await listInstanceSources(endpoint, first.next, signal);
  expect(first).toEqual({
    items: [
      {
        id: 'i-1',
        name: 'web',
        state: 'running',
        type: 't3.micro',
        publicIp: '3.0.0.1',
        privateIp: '172.31.0.4',
        rootDeviceName: '/dev/xvda',
        devices: [
          { device: '/dev/sdf', volumeId: 'vol-2' },
          { device: '/dev/xvda', volumeId: 'vol-1' },
        ],
      },
    ],
    next: 'page-two',
  });
  expect(second).toEqual({ items: [{ id: 'i-2', devices: [] }] });
  const shared = { Action: 'DescribeInstances', Version: '2016-11-15', MaxResults: '50' };
  expect(sent).toEqual([shared, { ...shared, NextToken: 'page-two' }]);
});
