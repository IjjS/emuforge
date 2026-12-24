import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import { ChoiceSelect } from '../../../components/choice-select';
import { EmulatorLine, type AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { useHeldChoice } from '../../../components/held-choice';
import type { ChoiceOption } from '../../../components/use-paged-choices';
import {
  bucketChoices,
  cachePolicyChoices,
  certificateChoices,
  connectionFunctionChoices,
  deploymentChoices,
  encryptionChoices,
  keyGroupChoices,
  lambdaFunctionChoices,
  lambdaParentArn,
  liveFunctionChoices,
  originControlChoices,
  originIdentityChoices,
  originRequestPolicyChoices,
  publishedVersionChoices,
  realtimeLogChoices,
  responseHeadersPolicyChoices,
  serverCertificateChoices,
  trustStoreChoices,
  vpcOriginChoices,
  type HeldChoiceSource,
} from './sources';

const PARENT = 'arn:aws:lambda:us-east-1:000000000000:function:orders';
const TOKEN = 'next/+page';
const DATE = '2026-12-23T12:30:00Z';

type Protocol = 'json' | 'xml' | 'iam';
type ListReply = (item?: string, token?: string, descriptors?: boolean, filter?: string) => Response;
interface Fixture {
  source: (endpoint: string) => HeldChoiceSource;
  operation: string;
  protocol: Protocol;
  reply: ListReply;
  parameters: (request: Request) => Promise<object>;
  firstParameters: object;
  nextParameters: object;
  value: (item: string) => string;
  label: (item: string) => string;
  description: string;
  sparseDescription?: string;
  emptyMessage: string;
}

function xmlResponse(body: string, status = 200) {
  return new Response(body, { status, headers: { 'Content-Type': 'application/xml' } });
}

function xml(tag: string, value: string | undefined) {
  return value === undefined ? '' : `<${tag}>${value}</${tag}>`;
}

function cfPage(root: string, item: string, marker?: string) {
  return xmlResponse(
    xml(root, xml('Items', item) + xml('NextMarker', marker) + xml('IsTruncated', String(Boolean(marker)))),
  );
}

async function query(request: Request) {
  return Object.fromEntries(new URL(request.url).searchParams);
}

async function xmlBody(request: Request) {
  const body = new DOMParser().parseFromString(await request.text(), 'text/xml');
  return Object.fromEntries(
    Array.from(body.documentElement.children, (element) => [element.localName, element.textContent]),
  );
}

type CfFixture = Pick<Fixture, 'source' | 'operation' | 'reply' | 'description' | 'emptyMessage'> &
  Partial<Pick<Fixture, 'parameters' | 'value' | 'label' | 'sparseDescription'>>;
function cfFixture(config: CfFixture, filter: Record<string, string> = {}): Fixture {
  return {
    protocol: 'xml',
    parameters: query,
    value: (item) => item,
    label: (item) => item,
    firstParameters: { MaxItems: '1', ...filter },
    nextParameters: { MaxItems: '1', ...filter, Marker: TOKEN },
    ...config,
  };
}

function versionReply(parent: string): ListReply {
  return (version, NextMarker, described = true) =>
    Response.json({
      Versions:
        version === undefined
          ? []
          : [
              {
                Version: version,
                FunctionArn: `${parent}:${version}`,
                ...(described ? { Description: 'Published release' } : {}),
              },
            ],
      NextMarker,
    });
}

const policies = [
  {
    source: cachePolicyChoices,
    operation: 'ListCachePolicies',
    kind: 'CachePolicy',
    emptyMessage: 'No cache policies available.',
  },
  {
    source: originRequestPolicyChoices,
    operation: 'ListOriginRequestPolicies',
    kind: 'OriginRequestPolicy',
    emptyMessage: 'No origin request policies available.',
  },
  {
    source: responseHeadersPolicyChoices,
    operation: 'ListResponseHeadersPolicies',
    kind: 'ResponseHeadersPolicy',
    emptyMessage: 'No response headers policies available.',
  },
] as const;

function policyReply(kind: string): ListReply {
  return (id, marker, described = true, type = 'managed') =>
    cfPage(
      `${kind}List`,
      id === undefined
        ? ''
        : xml(
            `${kind}Summary`,
            xml('Type', type) +
              xml(
                kind,
                xml('Id', id) +
                  (described
                    ? xml(`${kind}Config`, xml('Name', 'Policy name') + xml('Comment', 'Policy comment'))
                    : ''),
              ),
          ),
      marker,
    );
}

const fixtures: Fixture[] = [
  {
    source: (endpoint) => bucketChoices(endpoint, 1),
    operation: 'ListBuckets',
    protocol: 'xml',
    reply: (name, token, described = true) =>
      xmlResponse(
        xml(
          'ListAllMyBucketsResult',
          xml(
            'Buckets',
            name === undefined
              ? ''
              : xml(
                  'Bucket',
                  xml('Name', name) + (described ? xml('CreationDate', DATE) + xml('BucketRegion', 'us-east-1') : ''),
                ),
          ) + xml('ContinuationToken', token),
        ),
      ),
    parameters: query,
    firstParameters: { 'max-buckets': '1', 'x-id': 'ListBuckets' },
    nextParameters: { 'max-buckets': '1', 'continuation-token': TOKEN, 'x-id': 'ListBuckets' },
    value: (name) => name,
    label: (name) => name,
    description: creationDateText(new Date(DATE)),
    emptyMessage: 'No buckets available.',
  },
  {
    source: (endpoint) => certificateChoices(endpoint, 1),
    operation: 'ListCertificates',
    protocol: 'json',
    reply: (arn, NextToken, described = true) =>
      Response.json({
        CertificateSummaryList:
          arn === undefined
            ? []
            : [
                {
                  CertificateArn: arn,
                  ...(described ? { DomainName: 'example.invalid' } : {}),
                },
              ],
        NextToken,
      }),
    parameters: async (request) => request.json(),
    firstParameters: { MaxItems: 1 },
    nextParameters: { MaxItems: 1, NextToken: TOKEN },
    value: (arn) => arn,
    label: (arn) => arn,
    description: 'example.invalid',
    emptyMessage: 'No ACM certificates available.',
  },
  {
    source: (endpoint) => serverCertificateChoices(endpoint, 1),
    operation: 'ListServerCertificates',
    protocol: 'iam',
    reply: (id, marker, described = true) =>
      xmlResponse(
        xml(
          'ListServerCertificatesResponse',
          xml(
            'ListServerCertificatesResult',
            xml(
              'ServerCertificateMetadataList',
              id === undefined
                ? ''
                : xml(
                    'member',
                    xml('ServerCertificateId', id) +
                      (described ? xml('ServerCertificateName', 'Certificate name') : ''),
                  ),
            ) +
              xml('IsTruncated', String(Boolean(marker))) +
              xml('Marker', marker),
          ),
        ),
      ),
    parameters: async (request) => Object.fromEntries(new URLSearchParams(await request.text())),
    firstParameters: { Action: 'ListServerCertificates', Version: '2010-05-08', MaxItems: '1' },
    nextParameters: { Action: 'ListServerCertificates', Version: '2010-05-08', MaxItems: '1', Marker: TOKEN },
    value: (id) => id,
    label: (id) => id,
    description: 'Certificate name',
    emptyMessage: 'No IAM server certificates available.',
  },
  {
    source: lambdaFunctionChoices,
    operation: 'ListFunctions',
    protocol: 'json',
    reply: (item, NextMarker, described = true) =>
      Response.json({
        Functions:
          item === undefined
            ? []
            : [
                {
                  FunctionArn: `${PARENT}-${item}`,
                  FunctionName: `orders-${item}`,
                  ...(described ? { Runtime: 'python3.12', Description: 'Function description' } : {}),
                },
              ],
        NextMarker,
      }),
    parameters: query,
    firstParameters: {},
    nextParameters: { Marker: TOKEN },
    value: (item) => `${PARENT}-${item}`,
    label: (item) => `orders-${item}`,
    description: `${PARENT}-1 · python3.12 · Function description`,
    sparseDescription: `${PARENT}-2`,
    emptyMessage: 'No Lambda functions available.',
  },
  {
    source: (endpoint) => publishedVersionChoices(endpoint, PARENT, 1),
    operation: 'ListVersionsByFunction',
    protocol: 'json',
    reply: versionReply(PARENT),
    parameters: async (request) => {
      const path = new URL(request.url).pathname;
      return { parent: decodeURIComponent(path.split('/')[3] ?? ''), ...(await query(request)) };
    },
    firstParameters: { parent: PARENT, MaxItems: '1' },
    nextParameters: { parent: PARENT, MaxItems: '1', Marker: TOKEN },
    value: (item) => `${PARENT}:${item}`,
    label: (item) => item,
    description: `${PARENT}:1 · Published release`,
    sparseDescription: `${PARENT}:2`,
    emptyMessage: 'No published versions for this function.',
  },
  cfFixture({
    source: (endpoint) => originIdentityChoices(endpoint, 1),
    operation: 'ListCloudFrontOriginAccessIdentities',
    reply: (id, marker, described = true) =>
      cfPage(
        'CloudFrontOriginAccessIdentityList',
        id === undefined
          ? ''
          : xml(
              'CloudFrontOriginAccessIdentitySummary',
              xml('Id', id) + (described ? xml('Comment', 'Identity comment') : ''),
            ),
        marker,
      ),
    description: 'Identity comment',
    emptyMessage: 'No origin access identities available.',
  }),
  cfFixture({
    source: (endpoint) => originControlChoices(endpoint, 1),
    operation: 'ListOriginAccessControls',
    reply: (id, marker, described = true, type = 's3') =>
      cfPage(
        'OriginAccessControlList',
        id === undefined
          ? ''
          : xml(
              'OriginAccessControlSummary',
              xml('Id', id) +
                xml('OriginAccessControlOriginType', type) +
                (described ? xml('Name', 'Control name') + xml('SigningBehavior', 'always') : ''),
            ),
        marker,
      ),
    description: 'Control name · s3 · always',
    sparseDescription: 's3',
    emptyMessage: 'No S3 origin access controls available.',
  }),
  cfFixture({
    source: (endpoint) => vpcOriginChoices(endpoint, 1),
    operation: 'ListVpcOrigins',
    reply: (id, marker, described = true) =>
      cfPage(
        'VpcOriginList',
        id === undefined
          ? ''
          : xml(
              'VpcOriginSummary',
              xml('Id', id) +
                (described
                  ? xml('Name', 'VPC name') + xml('Status', 'Deployed') + xml('AccountId', '000000000000')
                  : ''),
            ),
        marker,
      ),
    description: 'VPC name · Deployed · 000000000000',
    emptyMessage: 'No VPC origins available.',
  }),
  cfFixture({
    source: (endpoint) => keyGroupChoices(endpoint, 1),
    operation: 'ListKeyGroups',
    reply: (id, marker, described = true) =>
      cfPage(
        'KeyGroupList',
        id === undefined
          ? ''
          : xml(
              'KeyGroupSummary',
              xml(
                'KeyGroup',
                xml('Id', id) +
                  (described ? xml('KeyGroupConfig', xml('Name', 'Group name') + xml('Comment', 'Group comment')) : ''),
              ),
            ),
        marker,
      ),
    description: 'Group name · Group comment',
    emptyMessage: 'No key groups available.',
  }),
  cfFixture(
    {
      source: (endpoint) => liveFunctionChoices(endpoint, 1),
      operation: 'ListFunctions',
      reply: (arn, marker, described = true, stage = 'LIVE') =>
        cfPage(
          'FunctionList',
          arn === undefined
            ? ''
            : xml(
                'FunctionSummary',
                xml('FunctionMetadata', xml('FunctionARN', arn) + xml('Stage', stage)) +
                  (described
                    ? xml('Name', 'Function name') + xml('FunctionConfig', xml('Runtime', 'cloudfront-js-2.0'))
                    : ''),
              ),
          marker,
        ),
      description: 'Function name · cloudfront-js-2.0',
      emptyMessage: 'No published CloudFront functions available.',
    },
    { Stage: 'LIVE' },
  ),
  cfFixture({
    source: (endpoint) => encryptionChoices(endpoint, 1),
    operation: 'ListFieldLevelEncryptionConfigs',
    reply: (id, marker, described = true) =>
      cfPage(
        'FieldLevelEncryptionList',
        id === undefined
          ? ''
          : xml('FieldLevelEncryptionSummary', xml('Id', id) + (described ? xml('Comment', 'Encryption comment') : '')),
        marker,
      ),
    description: 'Encryption comment',
    emptyMessage: 'No field-level encryption configs available.',
  }),
  cfFixture({
    source: (endpoint) => realtimeLogChoices(endpoint, 1),
    operation: 'ListRealtimeLogConfigs',
    reply: (arn, marker, described = true) =>
      cfPage(
        'RealtimeLogConfigs',
        arn === undefined
          ? ''
          : xml('member', xml('ARN', arn) + (described ? xml('Name', 'Log name') + xml('SamplingRate', '15') : '')),
        marker,
      ),
    description: 'Log name · 15%',
    emptyMessage: 'No realtime log configs available.',
  }),
  cfFixture({
    source: (endpoint) => deploymentChoices(endpoint, 1),
    operation: 'ListContinuousDeploymentPolicies',
    reply: (id, marker, described = true) =>
      cfPage(
        'ContinuousDeploymentPolicyList',
        id === undefined
          ? ''
          : xml(
              'ContinuousDeploymentPolicySummary',
              xml(
                'ContinuousDeploymentPolicy',
                xml('Id', id) +
                  (described
                    ? xml(
                        'ContinuousDeploymentPolicyConfig',
                        xml(
                          'StagingDistributionDnsNames',
                          xml('Quantity', '2') +
                            xml('Items', xml('DnsName', 'a.example.invalid') + xml('DnsName', 'b.example.invalid')),
                        ),
                      )
                    : ''),
              ),
            ),
        marker,
      ),
    description: 'a.example.invalid · b.example.invalid',
    emptyMessage: 'No continuous deployment policies available.',
  }),
  cfFixture({
    source: (endpoint) => connectionFunctionChoices(endpoint, 1),
    operation: 'ListConnectionFunctions',
    parameters: xmlBody,
    reply: (id, marker, described = true) =>
      xmlResponse(
        xml(
          'ListConnectionFunctionsResult',
          xml(
            'ConnectionFunctions',
            id === undefined
              ? ''
              : xml(
                  'ConnectionFunctionSummary',
                  xml('Id', id) + (described ? xml('Name', 'Connection name') + xml('Stage', 'DEVELOPMENT') : ''),
                ),
          ) + xml('NextMarker', marker),
        ),
      ),
    description: 'Connection name · DEVELOPMENT',
    emptyMessage: 'No connection functions available.',
  }),
  cfFixture({
    source: (endpoint) => trustStoreChoices(endpoint, 1),
    operation: 'ListTrustStores',
    parameters: xmlBody,
    reply: (id, marker, described = true) =>
      xmlResponse(
        xml(
          'ListTrustStoresResult',
          xml(
            'TrustStoreList',
            id === undefined
              ? ''
              : xml(
                  'TrustStoreSummary',
                  xml('Id', id) + (described ? xml('Name', 'Trust store name') + xml('Status', 'deployed') : ''),
                ),
          ) + xml('NextMarker', marker),
        ),
      ),
    description: 'Trust store name · deployed',
    emptyMessage: 'No trust stores available.',
  }),
  ...policies.map(({ source, operation, kind, emptyMessage }) =>
    cfFixture(
      {
        source: (endpoint) => source(endpoint, 1, 'managed'),
        operation,
        reply: policyReply(kind),
        description: 'Policy name · managed · Policy comment',
        sparseDescription: 'managed',
        emptyMessage,
      },
      { Type: 'managed' },
    ),
  ),
];

let endpoint: string;
let port = 8600;
let answer: (request: Request) => Response | Promise<Response>;
const requests: Request[] = [];

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  requests.length = 0;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return Promise.resolve(Response.json({ token: 'cloudfront-choices-test-session' }));
    }
    requests.push(request);
    return Promise.resolve(answer(request));
  });
});
afterEach(() => vi.unstubAllGlobals());

const localEmulator = { port: 9998, endpoint: 'https://127.0.0.1:9998' };
function connection(
  result: AreaConnection['result'] = { kind: 'connected', checkedAt: 0, emulator: localEmulator },
): AreaConnection {
  return { engineOrigin: endpoint, result };
}

function Field({
  source,
  current,
  status,
}: {
  source: HeldChoiceSource;
  current?: ChoiceOption | undefined;
  status: AreaConnection;
}) {
  const held = useHeldChoice(source, current, current, (a, b) => a.value === b.value);
  return (
    <>
      <EmulatorLine connection={status} />
      <ChoiceSelect
        source={held}
        things={source.things}
        none={source.none}
        value={current}
        onChange={() => {}}
        connection={status}
        triggerVariant="option"
      />
    </>
  );
}

function mount(source: HeldChoiceSource, status = connection(), current?: ChoiceOption) {
  const client = new QueryClient();
  const view = render(<Field source={source} status={status} current={current} />, {
    wrapper: ({ children }) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    ),
  });
  return (next: HeldChoiceSource) => view.rerender(<Field source={next} status={status} current={current} />);
}

function select() {
  const field = createWrapper(document.body).findSelect();
  if (field === null) throw new Error('Expected the held choice select');
  return field;
}

function dropdown() {
  return select().findDropdown();
}

function expectChoice(value: string, label: string, description?: string | null) {
  const option = dropdown().findOptionByValue(value);
  expect(option?.findLabel().getElement()).toHaveTextContent(label);
  if (description !== undefined) {
    expect(option?.findDescription()?.getElement().textContent ?? null).toBe(description);
  }
}

function assertFailure(message: string | RegExp) {
  return waitFor(() => expect(dropdown().findFooterRegion()?.getElement()).toHaveTextContent(message));
}

function refusal(protocol: Protocol, status: number, code: string, reason: string) {
  if (protocol === 'json') return Response.json({ __type: code, message: reason }, { status });
  const error = xml('Error', xml('Code', code) + xml('Message', reason));
  return xmlResponse(protocol === 'iam' ? xml('ErrorResponse', error) : error, status);
}

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function required<T>(value: T | undefined, description: string): T {
  if (value === undefined) throw new Error(`Missing ${description}`);
  return value;
}

describe.each(fixtures)('$operation ($protocol)', (fixture) => {
  const { source, operation, protocol, reply, parameters, firstParameters, nextParameters, value, label, description } =
    fixture;

  it('loads only when opened, shows the waiting state, and reads fresh choices when reopened', async () => {
    const first = deferredResponse();
    answer = () => first.promise;
    const choices = source(endpoint);
    mount(choices);
    expect(requests).toHaveLength(0);
    select().openDropdown();
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(dropdown().findFooterRegion()?.getElement()).toHaveTextContent(`Loading ${choices.things}`);
    first.resolve(reply('1'));
    await waitFor(() => expectChoice(value('1'), label('1'), description));

    select().closeDropdown();
    answer = () => reply('2');
    select().openDropdown();
    await waitFor(() => expectChoice(value('2'), label('2')));
    expect(dropdown().findOptionByValue(value('1'))).toBeNull();
    expect(requests).toHaveLength(2);
  });

  it('sends the returned token with the same scope, showing the identifiers and supplied descriptors', async () => {
    answer = () => (requests.length === 1 ? reply('1', TOKEN) : reply('2', undefined, false));
    mount(source(endpoint));
    select().openDropdown();
    await waitFor(() => expectChoice(value('1'), label('1'), description));
    expect(await parameters(required(requests[0], 'first request'))).toEqual(firstParameters);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expectChoice(value('2'), label('2'), fixture.sparseDescription ?? null));
    expect(await parameters(required(requests[1], 'continuation request'))).toEqual(nextParameters);
    expectChoice(value('1'), label('1'), description);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows a contextual empty state once the source is exhausted', async () => {
    answer = () => reply();
    mount(source(endpoint));
    select().openDropdown();
    expect(await screen.findByText(fixture.emptyMessage)).toBeVisible();
    expect(requests).toHaveLength(1);
  });

  it('shows the denial reason and retains the stored value through a failed lookup', async () => {
    const current = { value: value('8'), label: label('8') };
    answer = () => refusal(protocol, 403, 'AccessDenied', 'Read denied for this resource');
    mount(source(endpoint), connection(), current);
    select().openDropdown();
    await assertFailure(`Access denied. ${operation} was refused: Read denied for this resource`);
    expect(select().findTrigger().getElement()).toHaveTextContent(current.label);
    expect(select().findTrigger().getElement()).not.toHaveTextContent("Not in the emulator's list");
  });

  it('names the unavailable operation when the emulator returns 501', async () => {
    answer = () => refusal(protocol, 501, 'NotImplemented', 'Operation unavailable');
    mount(source(endpoint));
    select().openDropdown();
    await assertFailure(`Not implemented by the emulator. The emulator answered 501 Not Implemented for ${operation}`);
  });

  it('shows the engine connection state and where to recover it when the engine is unreachable', async () => {
    answer = () => {
      throw new TypeError('Failed to fetch');
    };
    mount(
      source(endpoint),
      connection({ kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: localEmulator.port }),
    );
    select().openDropdown();
    await assertFailure(`The EmuForge engine at ${endpoint} is not answering`);
    expect(screen.getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  });

  it('shows that the emulator needs starting independently of the engine connection', async () => {
    answer = () => refusal(protocol, 424, 'EmulatorUnavailable', 'Emulator is not running');
    mount(
      source(endpoint),
      connection({
        kind: 'emulator-unreachable',
        checkedAt: 0,
        emulator: localEmulator,
        reason: 'not_started',
        message: 'Emulator is not running',
      }),
    );
    select().openDropdown();
    await assertFailure(`Not started on port ${localEmulator.port}`);
    expect(screen.getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  });

  it('shows the returned service code and replaces the refusal when Retry succeeds', async () => {
    answer = () => refusal(protocol, 400, 'InvalidRequest', 'A supplied refusal');
    mount(source(endpoint));
    select().openDropdown();
    await assertFailure('InvalidRequest: A supplied refusal');
    answer = () => reply('1');
    select().findErrorRecoveryButton()?.click();
    await waitFor(() => expectChoice(value('1'), label('1'), description));
    expect(dropdown().getElement()).not.toHaveTextContent('InvalidRequest');
  });

  it('shows an unreadable refusal by HTTP status with no invented reason', async () => {
    answer = () => new Response('!!', { status: 418, headers: { 'Content-Type': 'text/plain' } });
    const choices = source(endpoint);
    mount(choices);
    select().openDropdown();
    expect(await screen.findByText(`The ${choices.things} could not be loaded: HTTP 418`)).toBeVisible();
  });

  it('keeps a superseded response from replacing the newer visit', async () => {
    const old = deferredResponse();
    answer = () => old.promise;
    mount(source(endpoint));
    select().openDropdown();
    await waitFor(() => expect(requests).toHaveLength(1));
    select().closeDropdown();
    await waitFor(() => expect(requests[0]?.signal.aborted).toBe(true));

    answer = () => reply('2');
    select().openDropdown();
    await waitFor(() => expectChoice(value('2'), label('2')));
    await act(() => old.resolve(reply('1')));
    expectChoice(value('2'), label('2'));
    expect(dropdown().findOptionByValue(value('1'))).toBeNull();
  });
});

it('sends the S3 prefix with and without a continuation token and retains the bucket creation date', async () => {
  const fixture = required(
    fixtures.find(({ operation }) => operation === 'ListBuckets'),
    'S3 fixture',
  );
  answer = () => (requests.length < 3 ? fixture.reply('assets', TOKEN) : fixture.reply('assets-more'));
  const source = bucketChoices(endpoint, 1);
  const signal = new AbortController().signal;
  const unfiltered = await source.read(endpoint, '', undefined, signal);
  const filtered = await source.read(endpoint, 'assets', undefined, signal);
  const continued = await source.read(endpoint, 'assets', filtered.next, signal);
  expect(unfiltered.items).toEqual([{ value: 'assets', label: 'assets', description: fixture.description }]);
  expect(filtered).toEqual(unfiltered);
  expect(continued.items.map(({ value }) => value)).toEqual(['assets-more']);
  expect(await Promise.all(requests.map(query))).toEqual([
    { 'max-buckets': '1', 'x-id': 'ListBuckets' },
    { 'max-buckets': '1', prefix: 'assets', 'x-id': 'ListBuckets' },
    { 'max-buckets': '1', prefix: 'assets', 'continuation-token': TOKEN, 'x-id': 'ListBuckets' },
  ]);
});

describe.each(policies)('$operation managed and custom traversal', ({ source, kind, emptyMessage }) => {
  it('traverses two pages per policy type without sending a marker to another type', async () => {
    const responses = [
      policyReply(kind)('managed-1', 'managed-2'),
      policyReply(kind)('managed-2'),
      policyReply(kind)('custom-1', 'custom-2', true, 'custom'),
      policyReply(kind)('custom-2', undefined, true, 'custom'),
    ];
    answer = () => required(responses[requests.length - 1], 'policy page');
    const choices = source(endpoint, 1);
    const signal = new AbortController().signal;
    const first = await choices.read(endpoint, '', undefined, signal);
    const second = await choices.read(endpoint, '', first.next, signal);
    const third = await choices.read(endpoint, '', second.next, signal);
    const fourth = await choices.read(endpoint, '', third.next, signal);
    const collected = [first, second, third, fourth].flatMap((page) => page.items);
    expect(collected.map(({ value, description }) => [value, description])).toEqual([
      ['managed-1', 'Policy name · managed · Policy comment'],
      ['managed-2', 'Policy name · managed · Policy comment'],
      ['custom-1', 'Policy name · custom · Policy comment'],
      ['custom-2', 'Policy name · custom · Policy comment'],
    ]);
    expect(fourth.next).toBeUndefined();
    expect(await Promise.all(requests.map(query))).toEqual([
      { MaxItems: '1', Type: 'managed' },
      { MaxItems: '1', Type: 'managed', Marker: 'managed-2' },
      { MaxItems: '1', Type: 'custom' },
      { MaxItems: '1', Type: 'custom', Marker: 'custom-2' },
    ]);
  });

  it('offers custom policies when the managed list is empty', async () => {
    const reply = policyReply(kind);
    answer = (request) =>
      new URL(request.url).searchParams.get('Type') === 'custom'
        ? reply('custom-1', undefined, true, 'custom')
        : reply();
    mount(source(endpoint, 1));
    select().openDropdown();

    await waitFor(() => expectChoice('custom-1', 'custom-1', 'Policy name · custom · Policy comment'));
    expect(screen.queryByText(emptyMessage)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(await Promise.all(requests.map(query))).toEqual([
      { MaxItems: '1', Type: 'managed' },
      { MaxItems: '1', Type: 'custom' },
    ]);
  });

  it('shows the empty message only after both policy types are exhausted', async () => {
    const reply = policyReply(kind);
    const custom = deferredResponse();
    answer = (request) => (new URL(request.url).searchParams.get('Type') === 'custom' ? custom.promise : reply());
    mount(source(endpoint, 1));
    select().openDropdown();

    await waitFor(() => expect(requests).toHaveLength(2));
    expect(await Promise.all(requests.map(query))).toEqual([
      { MaxItems: '1', Type: 'managed' },
      { MaxItems: '1', Type: 'custom' },
    ]);
    expect(screen.queryByText(emptyMessage)).toBeNull();
    custom.resolve(reply());
    expect(await screen.findByText(emptyMessage)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});

it('scopes the two ListFunctions choice keys by service', () => {
  expect(lambdaFunctionChoices(endpoint).key).toEqual(['aws', 'cloudfront', 'choices', 'ListFunctions', 'lambda']);
  expect(liveFunctionChoices(endpoint, 1).key).toEqual(['aws', 'cloudfront', 'choices', 'ListFunctions', 1]);
});

it.each([
  { operation: 'ListOriginAccessControls', rejected: 'lambda', eligible: 's3' },
  { operation: 'ListFunctions', rejected: 'DEVELOPMENT', eligible: 'LIVE' },
])(
  'skips ineligible $operation pages before and after the first visible page',
  async ({ operation, rejected, eligible }) => {
    const fixture = required(
      fixtures.find((entry) => entry.operation === operation && entry.protocol === 'xml'),
      operation,
    );
    const replies = [
      fixture.reply('hidden-1', 'm1', true, rejected),
      fixture.reply('1', 'm2', true, eligible),
      fixture.reply('hidden-2', 'm3', true, rejected),
      fixture.reply('2', undefined, true, eligible),
    ];
    answer = () => required(replies[requests.length - 1], 'filtered page');
    mount(fixture.source(endpoint));
    select().openDropdown();
    await waitFor(() => expectChoice('1', '1', fixture.description));
    expect(dropdown().findOptionByValue('hidden-1')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expectChoice('2', '2', fixture.description));
    expect(dropdown().findOptionByValue('hidden-2')).toBeNull();
    expect(await Promise.all(requests.map(query))).toEqual([
      fixture.firstParameters,
      { ...fixture.firstParameters, Marker: 'm1' },
      { ...fixture.firstParameters, Marker: 'm2' },
      { ...fixture.firstParameters, Marker: 'm3' },
    ]);
  },
);

it('continues past latest-only pages using the same exact parent ARN', async () => {
  const version = versionReply(PARENT);
  const replies = [version('$LATEST', 'first'), version('1', 'second'), version('$LATEST', 'third'), version('2')];
  answer = () => required(replies[requests.length - 1], 'version page');
  mount(publishedVersionChoices(endpoint, PARENT, 1));
  select().openDropdown();
  await waitFor(() => expectChoice(`${PARENT}:1`, '1', `${PARENT}:1 · Published release`));
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() => expectChoice(`${PARENT}:2`, '2'));
  expect(dropdown().findOptionByValue(`${PARENT}:$LATEST`)).toBeNull();
  expect(requests.map((request) => decodeURIComponent(new URL(request.url).pathname.split('/')[3] ?? ''))).toEqual([
    PARENT,
    PARENT,
    PARENT,
    PARENT,
  ]);
  expect(await Promise.all(requests.map(query))).toEqual([
    { MaxItems: '1' },
    { MaxItems: '1', Marker: 'first' },
    { MaxItems: '1', Marker: 'second' },
    { MaxItems: '1', Marker: 'third' },
  ]);
});

it('shows the published version empty message only after the last latest-only page', async () => {
  const emptyMessage = 'No published versions for this function.';
  const second = deferredResponse();
  answer = () => (requests.length === 1 ? versionReply(PARENT)('$LATEST', TOKEN) : second.promise);
  const source = publishedVersionChoices(endpoint, PARENT, 1);
  mount(source);
  select().openDropdown();
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(screen.queryByText(emptyMessage)).toBeNull();
  second.resolve(versionReply(PARENT)('$LATEST'));
  expect(await screen.findByText(emptyMessage)).toBeVisible();
});

it('keeps the latest parent when the previous function answers last', async () => {
  const old = deferredResponse();
  const nextParent = `${PARENT}-new`;
  answer = () => (requests.length === 1 ? old.promise : versionReply(nextParent)('1'));
  const rerender = mount(publishedVersionChoices(endpoint, PARENT));
  select().openDropdown();
  await waitFor(() => expect(requests).toHaveLength(1));
  rerender(publishedVersionChoices(endpoint, nextParent));
  await waitFor(() => expectChoice(`${nextParent}:1`, '1'));
  await act(() => old.resolve(versionReply(PARENT)('1')));
  expectChoice(`${nextParent}:1`, '1');
  expect(dropdown().findOptionByValue(`${PARENT}:1`)).toBeNull();
});

it('derives the exact parent from a numbered ARN and finds the held version by the full ARN', async () => {
  const stored = `${PARENT}:1`;
  expect(lambdaParentArn(stored)).toBe(PARENT);
  expect(lambdaParentArn(PARENT)).toBe(PARENT);
  expect(lambdaParentArn(`${PARENT}:prod`)).toBe(`${PARENT}:prod`);
  expect(lambdaParentArn(`${PARENT}:$LATEST`)).toBe(`${PARENT}:$LATEST`);
  answer = () => versionReply(PARENT)('1');
  const source = publishedVersionChoices(endpoint, lambdaParentArn(stored));
  mount(source, connection(), { value: stored, label: stored });
  select().openDropdown();
  await waitFor(() => expectChoice(stored, '1', `${stored} · Published release`));
  expect(select().findTrigger().getElement()).toHaveTextContent(`${stored} · Published release`);
});

it.each([PARENT.replace('us-east-1', 'us-west-2'), PARENT.replace('000000000000', '111122223333')])(
  'keeps a stored parent and version missing for a same-name function at %s',
  async (other) => {
    const parent = lambdaParentArn(`${PARENT}:1`);
    const parents = lambdaFunctionChoices(endpoint);
    const versions = publishedVersionChoices(endpoint, parent);
    answer = (request) =>
      request.url.endsWith('/functions')
        ? Response.json({ Functions: [{ FunctionName: 'orders', FunctionArn: other }] })
        : versionReply(other)('1');
    const signal = new AbortController().signal;
    const parentPage = await parents.read(endpoint, '', undefined, signal);
    expect(parentPage.items.map(({ value }) => value)).toEqual([other]);
    mount(versions, connection(), { value: `${parent}:1`, label: '1' });
    select().openDropdown();
    await waitFor(() => expect(select().findTrigger().getElement()).toHaveTextContent("Not in the emulator's list"));
    expect(dropdown().findOptionByValue(`${other}:1`)).toBeNull();
  },
);
