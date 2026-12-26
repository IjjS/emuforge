import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { allocateAddress, associateAddress, disassociateAddress, listAddresses, releaseAddress } from './address-api';

const sent: Record<string, string>[] = [];
const answers: { status: number; body: string }[] = [];
const signal = new AbortController().signal;
const Version = '2016-11-15';
let port = 9780;
let endpoint: string;

function answer(action: string, body: string) {
  answers.push({
    status: 200,
    body: `<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${body}</${action}Response>`,
  });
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
    return new Response(reply.body, { status: reply.status, headers: { 'content-type': 'text/xml' } });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Elastic IP requests', () => {
  it('reads every address without an argument and leaves out what the answer lacks', async () => {
    answer(
      'DescribeAddresses',
      `<addressesSet>
        <item><publicIp>3.0.0.1</publicIp><allocationId>eipalloc-1</allocationId><domain>vpc</domain>
          <publicIpv4Pool>amazon</publicIpv4Pool><networkBorderGroup>us-east-1</networkBorderGroup>
          <associationId>eipassoc-1</associationId><instanceId>i-1</instanceId>
          <networkInterfaceId>eni-1</networkInterfaceId><privateIpAddress>172.31.0.4</privateIpAddress>
          <tagSet><item><key>team</key><value>core</value></item><item><key>empty</key><value></value></item></tagSet>
        </item>
        <item><publicIp>3.0.0.2</publicIp><allocationId>eipalloc-2</allocationId><instanceId></instanceId></item>
      </addressesSet>`,
    );
    await expect(listAddresses(endpoint, signal)).resolves.toEqual([
      {
        publicIp: '3.0.0.1',
        allocationId: 'eipalloc-1',
        domain: 'vpc',
        pool: 'amazon',
        borderGroup: 'us-east-1',
        associationId: 'eipassoc-1',
        instanceId: 'i-1',
        interfaceId: 'eni-1',
        privateIp: '172.31.0.4',
        tags: [
          { key: 'team', value: 'core' },
          { key: 'empty', value: '' },
        ],
      },
      { publicIp: '3.0.0.2', allocationId: 'eipalloc-2', tags: [] },
    ]);
    expect(sent).toEqual([{ Action: 'DescribeAddresses', Version }]);
  });

  it('allocates with nothing but the action, and with the ordered elastic-ip tags when there are some', async () => {
    const body = '<publicIp>3.0.0.3</publicIp><allocationId>eipalloc-3</allocationId>';
    for (let call = 0; call < 3; call += 1) answer('AllocateAddress', body);
    const allocated = { publicIp: '3.0.0.3', allocationId: 'eipalloc-3' };
    await expect(allocateAddress(endpoint, {}, signal)).resolves.toEqual(allocated);
    await allocateAddress(endpoint, { tags: [] }, signal);
    await allocateAddress(
      endpoint,
      {
        tags: [
          { key: 'team', value: 'core' },
          { key: 'empty', value: '' },
        ],
      },
      signal,
    );
    expect(sent).toEqual([
      { Action: 'AllocateAddress', Version },
      { Action: 'AllocateAddress', Version },
      {
        Action: 'AllocateAddress',
        Version,
        'TagSpecification.1.ResourceType': 'elastic-ip',
        'TagSpecification.1.Tag.1.Key': 'team',
        'TagSpecification.1.Tag.1.Value': 'core',
        'TagSpecification.1.Tag.2.Key': 'empty',
        'TagSpecification.1.Tag.2.Value': '',
      },
    ]);
  });

  it('reports an allocation answered without its identity as a failure', async () => {
    answer('AllocateAddress', '<publicIp>3.0.0.3</publicIp>');
    await expect(allocateAddress(endpoint, {}, signal)).rejects.toThrow('AllocateAddress returned no');
  });

  it('associates by allocation and instance and always refuses reassociation', async () => {
    answer('AssociateAddress', '<return>true</return><associationId>eipassoc-9</associationId>');
    await expect(associateAddress(endpoint, { allocationId: 'eipalloc-1', instanceId: 'i-1' }, signal)).resolves.toBe(
      'eipassoc-9',
    );
    expect(sent).toEqual([
      {
        Action: 'AssociateAddress',
        Version,
        AllocationId: 'eipalloc-1',
        InstanceId: 'i-1',
        AllowReassociation: 'false',
      },
    ]);
  });

  it('disassociates by association ID alone and releases by allocation ID alone', async () => {
    answer('DisassociateAddress', '<return>true</return>');
    answer('ReleaseAddress', '<return>true</return>');
    await disassociateAddress(endpoint, 'eipassoc-1', signal);
    await releaseAddress(endpoint, 'eipalloc-1', signal);
    expect(sent).toEqual([
      { Action: 'DisassociateAddress', Version, AssociationId: 'eipassoc-1' },
      { Action: 'ReleaseAddress', Version, AllocationId: 'eipalloc-1' },
    ]);
  });

  it('rejects with the reason the emulator gave', async () => {
    answers.push({
      status: 400,
      body: '<Response><Errors><Error><Code>InvalidIPAddress.InUse</Code><Message>Still in use</Message></Error></Errors></Response>',
    });
    await expect(releaseAddress(endpoint, 'eipalloc-1', signal)).rejects.toMatchObject({
      failure: {
        kind: 'other',
        operation: 'ReleaseAddress',
        code: 'InvalidIPAddress.InUse',
        message: 'Still in use',
      },
    });
  });
});
