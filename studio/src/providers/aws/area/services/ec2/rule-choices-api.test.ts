import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { prefixListChoices } from './rule-choices';
import { getManagedPrefixListChoice, listManagedPrefixListChoices } from './rule-choices-api';

// The test plays the engine behind the page's `fetch`, answering in EC2's query protocol.

const sent: URLSearchParams[] = [];
let body = '';

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return new Response(JSON.stringify({ token: 'emuforge-test-token-868' }), { status: 200 });
    }
    sent.push(new URLSearchParams(await request.text()));
    return new Response(
      `<DescribeManagedPrefixListsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${body}</DescribeManagedPrefixListsResponse>`,
      { status: 200, headers: { 'content-type': 'text/xml' } },
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const ENDPOINT = engineEndpoint(9868);
const signal = () => new AbortController().signal;

it('asks DescribeManagedPrefixLists a page at a time and keeps what each list gave', async () => {
  body = `<prefixListSet>
    <item><prefixListId>pl-own</prefixListId><prefixListName>office</prefixListName><addressFamily>IPv6</addressFamily><ownerId>000000000000</ownerId></item>
    <item><prefixListId>pl-aws</prefixListId><ownerId>AWS</ownerId></item>
    <item><prefixListName>no id</prefixListName></item>
  </prefixListSet><nextToken>t-2</nextToken>`;
  expect(await listManagedPrefixListChoices(ENDPOINT, undefined, signal())).toEqual({
    choices: [
      { id: 'pl-own', name: 'office', family: 'IPv6', owner: '000000000000' },
      { id: 'pl-aws', owner: 'AWS' },
    ],
    nextToken: 't-2',
  });
  body = '<prefixListSet/>';
  expect(await listManagedPrefixListChoices(ENDPOINT, 't-2', signal())).toEqual({ choices: [] });
  expect(sent.map((each) => [each.get('Action'), each.get('MaxResults'), each.get('NextToken')])).toEqual([
    ['DescribeManagedPrefixLists', '50', null],
    ['DescribeManagedPrefixLists', '50', 't-2'],
  ]);
});

it('asks for one list by the filter prefix-list-id; an empty answer is none', async () => {
  body =
    '<prefixListSet><item><prefixListId>pl-own</prefixListId><prefixListName>office</prefixListName></item></prefixListSet>';
  expect(await getManagedPrefixListChoice(ENDPOINT, 'pl-own', signal())).toEqual({ id: 'pl-own', name: 'office' });
  body = '<prefixListSet/>';
  expect(await getManagedPrefixListChoice(ENDPOINT, 'pl-gone', signal())).toBeUndefined();
  expect(sent.map((each) => [each.get('Action'), each.get('Filter.1.Name'), each.get('Filter.1.Value.1')])).toEqual([
    ['DescribeManagedPrefixLists', 'prefix-list-id', 'pl-own'],
    ['DescribeManagedPrefixLists', 'prefix-list-id', 'pl-gone'],
  ]);
});

it('describes a list by its ID, family and owner, leaving out what is missing', () => {
  const { optionOf } = prefixListChoices(ENDPOINT);
  expect(optionOf({ id: 'pl-1', name: 'office', family: 'IPv4', owner: 'AWS' })).toEqual({
    value: 'pl-1',
    label: 'office',
    description: 'pl-1 · IPv4 · Owner AWS',
  });
  expect(optionOf({ id: 'pl-2' })).toEqual({ value: 'pl-2', label: 'pl-2', description: 'pl-2' });
});
