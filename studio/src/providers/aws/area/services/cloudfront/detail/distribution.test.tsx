import {
  CloudFrontClient,
  DeleteDistributionCommand,
  GetDistributionCommand,
  GetMonitoringSubscriptionCommand,
  ListDistributionsCommand,
  ListTagsForResourceCommand,
  type Distribution,
  type DistributionConfig,
} from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { creationDateText } from '../../../components/format-date';
import { CLOUDFRONT_PATH, DISTRIBUTIONS_PATH, distributionPath, editDistributionPath } from '../paths';
import { DISTRIBUTIONS_KEY, distributionConfigKey, distributionKey } from '../queries';

await preloadArea(() => import('../../../index'));

const ID = 'EXTERNAL/%2F';
const ARN = 'arn:aws:cloudfront::000000000000:distribution/EXTERNAL/%2F';
const DOMAIN = 'Example-Upper.invalid:4321';
const ETAG = '"v1/+"';
const LAST_MODIFIED = new Date('2026-11-20T12:34:56Z');
const DETAIL = distributionPath(ID);

const list = vi.fn<(input: ListDistributionsCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const read = vi.fn<(input: GetDistributionCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const remove = vi.fn<(input: DeleteDistributionCommand['input'], signal: AbortSignal) => Promise<unknown>>();

type Command =
  | ListDistributionsCommand
  | GetDistributionCommand
  | DeleteDistributionCommand
  | ListTagsForResourceCommand
  | GetMonitoringSubscriptionCommand;

function distribution(config: Partial<DistributionConfig> = {}, overrides: Partial<Distribution> = {}, etag = ETAG) {
  return {
    ETag: etag,
    Distribution: {
      Id: ID,
      ARN,
      DomainName: DOMAIN,
      Status: 'InProgress',
      LastModifiedTime: LAST_MODIFIED,
      InProgressInvalidationBatches: 0,
      DistributionConfig: {
        Enabled: false,
        CallerReference: 'external-maker',
        Comment: 'External configuration',
        ...config,
      },
      ...overrides,
    },
  };
}

const richConfig = {
  Aliases: { Quantity: 2, Items: ['one.alias.invalid', '*.alias.invalid'] },
  DefaultRootObject: 'home.html',
  PriceClass: 'PriceClass_200',
  HttpVersion: 'http2and3',
  IsIPV6Enabled: false,
  ContinuousDeploymentPolicyId: 'continuous-external',
  AnycastIpListId: 'anycast-external',
  ConnectionFunctionAssociation: { Id: 'connection-external' },
  TenantConfig: {
    ParameterDefinitions: [
      {
        Name: 'tenant-key',
        Definition: {
          StringSchema: { DefaultValue: 'tenant-default', Required: true, Comment: 'Tenant parameter description' },
        },
      },
    ],
  },
  ConnectionMode: 'direct',
  Staging: false,
  Origins: {
    Quantity: 3,
    Items: [
      {
        Id: 'origin-secondary',
        DomainName: 'origin-secondary.invalid',
        OriginPath: '/secondary-root',
        ConnectionAttempts: 2,
        OriginShield: { Enabled: true, OriginShieldRegion: 'us-west-2' },
        S3OriginConfig: { OriginAccessIdentity: 'origin-access-identity/test', OriginReadTimeout: 21 },
      },
      {
        Id: 'origin-primary',
        DomainName: 'origin-primary.invalid',
        OriginAccessControlId: 'external-control',
        ResponseCompletionTimeout: 14,
        CustomOriginConfig: {
          HTTPPort: 80,
          HTTPSPort: 443,
          OriginProtocolPolicy: 'https-only',
          OriginSslProtocols: { Quantity: 1, Items: ['TLSv1.2'] },
          OriginReadTimeout: 22,
          OriginKeepaliveTimeout: 13,
          IpAddressType: 'dualstack',
          OriginMtlsConfig: { ClientCertificateArn: 'arn:local:client-certificate' },
        },
        CustomHeaders: {
          Quantity: 2,
          Items: [
            { HeaderName: 'X-External-First', HeaderValue: 'secret-first' },
            { HeaderName: 'X-External-Second', HeaderValue: 'secret-second' },
          ],
        },
      },
      {
        Id: 'vpc-origin',
        DomainName: 'vpc-origin.invalid',
        VpcOriginConfig: { VpcOriginId: 'vpc-external', OriginKeepaliveTimeout: 25, OriginReadTimeout: 26 },
      },
    ],
  },
  OriginGroups: {
    Quantity: 2,
    Items: [
      {
        Id: 'failover-first',
        SelectionCriteria: 'media-quality-based',
        FailoverCriteria: { StatusCodes: { Quantity: 2, Items: [503, 504] } },
        Members: { Quantity: 2, Items: [{ OriginId: 'origin-primary' }, { OriginId: 'origin-secondary' }] },
      },
      {
        Id: 'failover-second',
        FailoverCriteria: { StatusCodes: { Quantity: 1, Items: [502] } },
        Members: { Quantity: 2, Items: [{ OriginId: 'vpc-origin' }, { OriginId: 'origin-secondary' }] },
      },
    ],
  },
  DefaultCacheBehavior: {
    TargetOriginId: 'origin-primary',
    ViewerProtocolPolicy: 'redirect-to-https',
    AllowedMethods: {
      Quantity: 3,
      Items: ['GET', 'HEAD', 'OPTIONS'],
      CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] },
    },
    CachePolicyId: 'cache-policy-external',
    OriginRequestPolicyId: 'request-policy-external',
    ResponseHeadersPolicyId: 'headers-policy-external',
    TrustedSigners: { Enabled: true, Quantity: 1, Items: ['signer-external'] },
    TrustedKeyGroups: { Enabled: true, Quantity: 1, Items: ['group-external'] },
    LambdaFunctionAssociations: {
      Quantity: 1,
      Items: [{ LambdaFunctionARN: 'arn:local:function:2', EventType: 'origin-request', IncludeBody: false }],
    },
    FunctionAssociations: {
      Quantity: 1,
      Items: [{ FunctionARN: 'arn:local:cf-function', EventType: 'viewer-request' }],
    },
    RealtimeLogConfigArn: 'arn:local:realtime-logs',
    FieldLevelEncryptionId: 'encryption-config-external',
    GrpcConfig: { Enabled: true },
    SmoothStreaming: false,
    Compress: true,
  },
  CacheBehaviors: {
    Quantity: 2,
    Items: [
      {
        PathPattern: '/z-priority/*',
        TargetOriginId: 'failover-first',
        ViewerProtocolPolicy: 'allow-all',
        MinTTL: 0,
        DefaultTTL: 3100,
        MaxTTL: 6200,
        ForwardedValues: {
          QueryString: true,
          QueryStringCacheKeys: { Quantity: 1, Items: ['query-external'] },
          Cookies: { Forward: 'whitelist', WhitelistedNames: { Quantity: 1, Items: ['external-cookie'] } },
          Headers: { Quantity: 1, Items: ['X-External-Forwarded'] },
        },
      },
      { PathPattern: '/a-last/*', TargetOriginId: 'origin-secondary', ViewerProtocolPolicy: 'https-only' },
    ],
  },
  CacheTagConfig: { HeaderName: 'X-Cache-Tag' },
  ViewerCertificate: {
    ACMCertificateArn: 'arn:local:certificate',
    CloudFrontDefaultCertificate: false,
    MinimumProtocolVersion: 'TLSv1.2_2021',
    SSLSupportMethod: 'sni-only',
    CertificateSource: 'acm',
  },
  ViewerMtlsConfig: {
    Mode: 'passthrough',
    TrustStoreConfig: {
      TrustStoreId: 'trust-store-external',
      AdvertiseTrustStoreCaNames: true,
      IgnoreCertificateExpiry: false,
    },
  },
  Restrictions: { GeoRestriction: { RestrictionType: 'blacklist', Quantity: 2, Items: ['JP', 'KR'] } },
  WebACLId: 'web-acl-external',
  Logging: { Enabled: true, IncludeCookies: false, Bucket: 'logs.external.invalid', Prefix: 'distribution-logs/' },
  CustomErrorResponses: {
    Quantity: 1,
    Items: [{ ErrorCode: 500, ResponseCode: '200', ResponsePagePath: '/friendly.html', ErrorCachingMinTTL: 15 }],
  },
} satisfies Partial<DistributionConfig>;

function richDistribution() {
  return distribution(richConfig, {
    ActiveTrustedSigners: {
      Enabled: true,
      Quantity: 1,
      Items: [{ AwsAccountNumber: '111122223333', KeyPairIds: { Quantity: 1, Items: ['active-signer-key'] } }],
    },
    ActiveTrustedKeyGroups: {
      Enabled: true,
      Quantity: 1,
      Items: [{ KeyGroupId: 'active-key-group', KeyPairIds: { Quantity: 1, Items: ['active-group-key'] } }],
    },
    AliasICPRecordals: [{ CNAME: 'recordal.alias.invalid', ICPRecordalStatus: 'APPROVED' }],
  });
}

function listing(...ids: string[]) {
  return { DistributionList: { Items: ids.map((Id) => ({ Id })), Quantity: ids.length } };
}

function refusal(status: number, code = 'SyntaxError', message?: string) {
  return {
    name: code,
    message,
    $metadata: { httpStatusCode: status },
    ...(code === 'SyntaxError' ? {} : { $fault: status < 500 ? 'client' : 'server' }),
  };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  list.mockReset().mockRejectedValue(new Error('Unexpected distribution listing'));
  read.mockReset().mockRejectedValue(new Error('Unexpected distribution read'));
  remove.mockReset().mockRejectedValue(new Error('Unexpected deletion'));
  vi.spyOn(
    CloudFrontClient.prototype as {
      send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation(async (command, { abortSignal }) => {
    if (command instanceof ListDistributionsCommand) return list(command.input, abortSignal);
    if (command instanceof GetDistributionCommand) return read(command.input, abortSignal);
    if (command instanceof DeleteDistributionCommand) return remove(command.input, abortSignal);
    if (command instanceof ListTagsForResourceCommand) return { Tags: { Items: [] } };
    if (command instanceof GetMonitoringSubscriptionCommand) throw refusal(404, 'NoSuchMonitoringSubscription');
    throw new Error('Unexpected CloudFront command');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function click(name: string, element: HTMLElement = document.body) {
  fireEvent.click(within(element).getByRole('button', { name }));
}

function section(title: string) {
  const containers = createWrapper(screen.getByRole('main')).findAllContainers();
  return present(
    containers.find((container) => container.findHeader()?.getElement().textContent === title),
    title,
  );
}

function details() {
  const pairs = present(createWrapper(section('Details').getElement()).findKeyValuePairs(), 'Distribution identity');
  return new Map(pairs.findItems().map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()]));
}

it('follows the encoded ID link and keeps exact identity and linked ancestors', async () => {
  list.mockResolvedValueOnce(listing(ID));
  read.mockResolvedValueOnce(distribution());
  const { router } = renderApp(DISTRIBUTIONS_PATH);
  const content = await screen.findByRole('region', { name: 'Distributions' });
  const link = await within(content).findByRole('link', { name: ID });
  expect(link).toHaveAttribute('href', '/aws/cloudfront/distributions/EXTERNAL%2F%252F');
  fireEvent.click(link);
  expect(await screen.findByRole('heading', { name: ID, level: 1 })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(document.title).toBe(`${ID} | EmuForge Studio`);
  const breadcrumbs = present(createWrapper().findBreadcrumbGroup(), 'Breadcrumbs');
  expect(
    breadcrumbs.findBreadcrumbLinks().map((crumb) => {
      const element = crumb.getElement();
      return [
        element.textContent,
        (element.closest('a[href]') ?? element.querySelector('a[href]'))?.getAttribute('href'),
      ];
    }),
  ).toEqual([
    ['EmuForge', '/'],
    ['AWS', '/aws'],
    ['CloudFront', CLOUDFRONT_PATH],
    ['Distributions', DISTRIBUTIONS_PATH],
    [ID, undefined],
  ]);
  const navigation = present(createWrapper().findSideNavigation(), 'CloudFront navigation');
  expect(within(navigation.getElement()).getByRole('link', { name: 'Distributions' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByText('These distributions are in your local emulator')).toBeInTheDocument();
  await screen.findByText(ETAG);
  expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }]);
});

it('shows the returned identity, version, deployment state, date and counts', async () => {
  read.mockResolvedValueOnce(richDistribution());
  renderApp(DETAIL);
  await screen.findByText(ETAG);
  const identity = details();
  for (const [field, value] of Object.entries({
    ID,
    ARN,
    'Domain name': DOMAIN,
    Status: 'InProgress',
    'Enabled state': 'Disabled',
    'Last modified': creationDateText(LAST_MODIFIED),
    'In-progress invalidation count': '0',
    ETag: ETAG,
    'Caller reference': 'external-maker',
    'Connection mode': 'direct',
    Staging: 'Disabled',
  })) {
    expect(identity.get(field)?.getElement()).toHaveTextContent(value);
  }
});

it('renders complete settings grouped by purpose, retaining item precedence and external values', async () => {
  read.mockResolvedValueOnce(richDistribution());
  renderApp(DETAIL);
  await screen.findByRole('heading', { name: 'Signers and key groups' });

  const groups = {
    General: [
      'External configuration',
      'one.alias.invalid',
      '*.alias.invalid',
      'home.html',
      'PriceClass_200',
      'http2and3',
      'continuous-external',
      'anycast-external',
      'connection-external',
      'tenant-key',
      'tenant-default',
      'Tenant parameter description',
    ],
    'Origins and failover': [
      'origin-secondary.invalid',
      '/secondary-root',
      'us-west-2',
      'origin-access-identity/test',
      'origin-primary.invalid',
      'external-control',
      'https-only',
      'TLSv1.2',
      'dualstack',
      'arn:local:client-certificate',
      'X-External-First',
      'X-External-Second',
      'vpc-external',
      'media-quality-based',
      '503',
      '504',
      '502',
    ],
    'Cache behaviors': [
      'Default behavior',
      'redirect-to-https',
      'OPTIONS',
      'cache-policy-external',
      'request-policy-external',
      'headers-policy-external',
      'signer-external',
      'group-external',
      'arn:local:function:2',
      'origin-request',
      'arn:local:cf-function',
      'viewer-request',
      'arn:local:realtime-logs',
      'encryption-config-external',
      '3100',
      '6200',
      'query-external',
      'whitelist',
      'external-cookie',
      'X-External-Forwarded',
      'X-Cache-Tag',
    ],
    'Security and certificates': [
      'arn:local:certificate',
      'TLSv1.2_2021',
      'sni-only',
      'acm',
      'passthrough',
      'trust-store-external',
      'web-acl-external',
      'blacklist',
      'JP',
      'KR',
    ],
    'Logging and errors': ['logs.external.invalid', 'distribution-logs/', '500', '200', '/friendly.html', '15'],
    'Signers and key groups': [
      '111122223333',
      'active-signer-key',
      'active-key-group',
      'active-group-key',
      'recordal.alias.invalid',
      'APPROVED',
    ],
  };
  for (const [title, values] of Object.entries(groups)) {
    const body = section(title).findContent().getElement();
    for (const value of values) expect(body).toHaveTextContent(value);
  }
  const origins = section('Origins and failover').findContent().getElement().textContent ?? '';
  const behaviors = section('Cache behaviors').findContent().getElement().textContent ?? '';
  const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
  expect(headings.slice(headings.indexOf('Details'), headings.indexOf('General') + 1)).toEqual([
    'Details',
    'Tags',
    'Monitoring subscription',
    'General',
  ]);
  expect(origins).toMatch(/origin-secondary\.invalid.*origin-primary\.invalid.*vpc-origin\.invalid/);
  expect(origins).toMatch(/failover-first.*503.*504.*origin-primary.*origin-secondary.*failover-second.*502/);
  expect(behaviors).toMatch(/Default behavior.*\/z-priority\/\*.*\/a-last\/\*/);
  expect(origins).toMatch(/Origins3 entries/);
  expect(origins).toMatch(/Origin domainorigin-primary\.invalid/);
  expect(origins).toMatch(/Origin SSL protocols1 entry/);
  expect(origins).toMatch(/Origin shieldOrigin shield enabledEnabled/);
  expect(behaviors).toMatch(/Allowed methods3 entriesGETHEADOPTIONSCached methods2 entriesGETHEAD/);
  expect(behaviors).toMatch(/Min TTL0/);
  expect(behaviors).toMatch(/Include bodyDisabled/);
  expect(behaviors).toMatch(/Field-level encryption configencryption-config-external/);
  expect(behaviors).toMatch(/gRPC configgRPC enabledEnabled/);
  expect(behaviors).toMatch(/CookiesCookie forwardingwhitelist/);
  const logging = section('Logging and errors').findContent().getElement();
  expect(logging).toHaveTextContent('LoggingLogging enabledEnabled');
  expect(logging).toHaveTextContent('Include cookiesDisabled');
  expect(screen.getByText('Anycast IP list ID')).toBeVisible();
  expect(screen.getByText('CloudFront default certificate')).toBeVisible();
  expect(screen.getByText('ACM certificate ARN')).toBeVisible();
  expect(screen.getByText('Default root object')).toBeVisible();
  expect(screen.getByText('Price class')).toBeVisible();
  expect(screen.queryByText('Quantity')).not.toBeInTheDocument();
  expect(screen.queryByText('Items')).not.toBeInTheDocument();
});

it('shows empty collections once and keeps the returned count when items differ or are missing', async () => {
  read.mockResolvedValueOnce(
    distribution(
      {
        Aliases: { Quantity: 7, Items: ['one.alias.invalid'] },
        Origins: { Quantity: 3, Items: [] },
        OriginGroups: { Quantity: 0 },
        CacheBehaviors: { Quantity: 2 },
        Logging: { Enabled: false },
      },
      {
        AliasICPRecordals: [],
        ActiveTrustedKeyGroups: { Enabled: false, Quantity: 0, Items: [] },
      },
    ),
  );
  renderApp(DETAIL);
  await screen.findByText('one.alias.invalid');
  const general = section('General').findContent().getElement();
  const origins = section('Origins and failover').findContent().getElement();
  const behaviors = section('Cache behaviors').findContent().getElement();
  const signers = present(section('Security and certificates').findFooter(), 'Signer settings').getElement();
  expect(general).toHaveTextContent('Alternate domain names7 entriesone.alias.invalid');
  expect(origins).toHaveTextContent('Origins3 entries · Items not returned');
  expect(origins).toHaveTextContent('Failover groups0 entries');
  expect(within(origins).getAllByText('0 entries')).toHaveLength(1);
  expect(behaviors).toHaveTextContent('Path behaviors2 entries · Items not returned');
  expect(within(behaviors).queryByText('0 entries')).not.toBeInTheDocument();
  expect(signers).toHaveTextContent('Alias ICP recordals0 entries');
  expect(within(signers).getAllByText('0 entries')).toHaveLength(1);
  expect(signers).toHaveTextContent('Active trusted key groups0 entries · Disabled');
  expect(section('Logging and errors').findContent().getElement()).toHaveTextContent('LoggingLogging enabledDisabled');
  expect(screen.queryByText('None')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Signers and key groups' })).not.toBeInTheDocument();
});

it('keeps a returned inactive signer state and count together in Security', async () => {
  read.mockResolvedValueOnce(distribution({}, { ActiveTrustedSigners: { Enabled: false, Quantity: 0 } }));
  renderApp(DETAIL);
  await screen.findByRole('heading', { name: 'Security and certificates' });
  const security = section('Security and certificates');
  const signers = present(security.findFooter(), 'Signer settings').getElement();
  expect(security.findContent().getElement()).toHaveTextContent('Restrictions');
  expect(security.findContent().getElement()).not.toHaveTextContent('Active trusted signers');
  expect(signers).toHaveTextContent('Active trusted signers0 entries · Disabled');
  expect(within(signers).getAllByText('0 entries · Disabled')).toHaveLength(1);
  expect(within(signers).queryByText('Active trusted key groups')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Signers and key groups' })).not.toBeInTheDocument();
});

it('copies the original identity and version values without turning the domain into a link', async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  read.mockResolvedValueOnce(distribution());
  renderApp(DETAIL);
  await user.click(await screen.findByRole('button', { name: 'Copy ID' }));
  await user.click(screen.getByRole('button', { name: 'Copy ARN' }));
  await user.click(screen.getByRole('button', { name: 'Copy domain name' }));
  await user.click(screen.getByRole('button', { name: 'Copy ETag' }));
  await user.click(screen.getByRole('button', { name: 'Copy caller reference' }));
  await waitFor(() => expect(writeText.mock.calls).toStrictEqual([[ID], [ARN], [DOMAIN], [ETAG], ['external-maker']]));
  expect(screen.queryByRole('link', { name: DOMAIN })).not.toBeInTheDocument();
});

it('uses a dash without a copy action for absent data', async () => {
  read.mockResolvedValueOnce({
    ...distribution(
      { CallerReference: undefined },
      { ARN: undefined, DomainName: undefined, LastModifiedTime: undefined },
    ),
    ETag: undefined,
  });
  renderApp(DETAIL);
  await screen.findByRole('heading', { name: 'Details' });
  const identity = details();
  for (const label of [
    'ARN',
    'Domain name',
    'Last modified',
    'Connection mode',
    'Staging',
    'ETag',
    'Caller reference',
  ]) {
    expect(identity.get(label)?.getElement()).toHaveTextContent(/^\s*-\s*$/);
    expect(identity.get(label)?.findCopyToClipboard()).toBeNull();
  }
});

it('describes each masked header control and resets independent visibility on refresh', async () => {
  read
    .mockResolvedValueOnce(richDistribution())
    .mockResolvedValueOnce(distribution({ ...richConfig, Comment: 'Updated externally' }, {}, 'new-version'));
  const { container } = renderApp(DETAIL);
  const first = { name: 'Show value', description: 'X-External-First' };
  const second = { name: 'Show value', description: 'X-External-Second' };
  const firstToggle = await screen.findByRole('button', first);
  const secondToggle = screen.getByRole('button', second);
  expect(screen.getAllByText('Hidden value')).toHaveLength(2);
  for (const mask of screen.getAllByText('Hidden value')) {
    expect(mask.closest('[aria-hidden="true"]')).toBeNull();
  }
  for (const bullets of screen.getAllByText('••••••••')) {
    expect(bullets).toHaveAttribute('aria-hidden', 'true');
  }
  expect(container.innerHTML).not.toMatch(/secret-first|secret-second/);

  fireEvent.click(firstToggle);
  expect(screen.getByText('secret-first')).toBeVisible();
  expect(container.innerHTML).not.toContain('secret-second');
  expect(screen.getAllByRole('button', { name: 'Show value' })).toEqual([secondToggle]);
  expect(screen.getAllByText('Hidden value')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Hide value', description: first.description }));
  expect(container.innerHTML).not.toMatch(/secret-first|secret-second/);
  expect(screen.getByRole('button', first)).toBe(firstToggle);

  fireEvent.click(secondToggle);
  expect(screen.getByText('secret-second')).toBeVisible();
  expect(container.innerHTML).not.toContain('secret-first');
  expect(screen.getByRole('button', { name: 'Hide value', description: second.description })).toBe(secondToggle);
  click('Refresh');
  expect(await screen.findByText('Updated externally')).toBeInTheDocument();
  expect(screen.getByText('new-version')).toBeInTheDocument();
  expect(screen.queryByText(ETAG)).not.toBeInTheDocument();
  expect(screen.getByRole('button', first)).toBeVisible();
  expect(screen.getByRole('button', second)).toBeVisible();
  expect(screen.getAllByText('Hidden value')).toHaveLength(2);
  expect(container.innerHTML).not.toMatch(/secret-first|secret-second/);
  expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }, { Id: ID }]);
});

it.each<[string, Partial<DistributionConfig>, string]>([
  ['staging', { Staging: true }, 'This is a staging distribution.'],
  ['tenant-only', { ConnectionMode: 'tenant-only' }, 'This distribution is tenant-only.'],
])('shows external settings and API guidance for %s without modification controls', async (_mode, config, reason) => {
  read.mockResolvedValueOnce(distribution(config));
  renderApp(DETAIL);
  expect(await screen.findByText('Manage this configuration with the CloudFront API.')).toBeInTheDocument();
  expect(screen.getByText(reason)).toBeVisible();
  expect(screen.getByText('External configuration')).toBeVisible();
  expect(screen.getByText(ETAG)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
  expect(remove).not.toHaveBeenCalled();
});

it('shows missing distribution guidance and a way back to Distributions', async () => {
  read.mockRejectedValueOnce(refusal(404, 'NoSuchDistribution'));
  list.mockResolvedValueOnce(listing());
  const { router } = renderApp(DETAIL);
  const content = await screen.findByRole('region', { name: ID });
  const back = await within(content).findByRole('link', { name: 'Go to Distributions' });
  expect(content).toHaveTextContent(`Distribution ${ID} was not found in your local emulator.`);
  expect(back).toHaveAttribute('href', DISTRIBUTIONS_PATH);
  expect(within(content).getByRole('heading', { name: ID, level: 1 })).toBeInTheDocument();
  fireEvent.click(back);
  expect(await screen.findByText('No distributions in your local emulator.')).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(DISTRIBUTIONS_PATH);
});

it('announces the first detail read while awaiting GetDistribution', async () => {
  const reply = hold();
  read.mockReturnValueOnce(reply.promise);
  renderApp(DETAIL);
  await waitFor(() => expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }]));
  expect(screen.getByText('Loading distribution…')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  await act(() => reply.resolve(distribution()));
  expect(await screen.findByText(ETAG)).toBeVisible();
});

it('reads fresh values when the same detail is reopened', async () => {
  read
    .mockResolvedValueOnce(distribution())
    .mockResolvedValueOnce(distribution({ Comment: 'Outside update' }, {}, 'new-version'));
  const { router } = renderApp(DETAIL);
  await screen.findByText(ETAG);
  await act(() => router.navigate(CLOUDFRONT_PATH));
  await act(() => router.navigate(DETAIL));
  expect(await screen.findByText('new-version')).toBeVisible();
  expect(screen.getByText('Outside update')).toBeVisible();
  expect(screen.queryByText(ETAG)).not.toBeInTheDocument();
  expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }, { Id: ID }]);
});

it('ignores the aborted GetDistribution reply that finishes after a newer visit', async () => {
  const earlier = hold();
  read
    .mockReturnValueOnce(earlier.promise)
    .mockResolvedValueOnce(distribution({ Comment: 'Newer configuration' }, {}, 'new-version'));
  const { router } = renderApp(DETAIL);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  await act(() => router.navigate(CLOUDFRONT_PATH));
  await act(() => router.navigate(DETAIL));
  await screen.findByText('new-version');
  await act(() => earlier.resolve(distribution({ Comment: 'Obsolete configuration' })));
  expect(read.mock.calls[0]?.[1].aborted).toBe(true);
  expect(screen.queryByText('Obsolete configuration')).not.toBeInTheDocument();
  expect(screen.getByText('Newer configuration')).toBeVisible();
});

it.each([
  [
    'denied',
    refusal(403, 'AccessDenied', 'Denied by local policy'),
    ['Access denied', 'GetDistribution was refused: Denied by local policy'],
  ],
  [
    'engine unreachable',
    new TypeError('network error'),
    ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
  ],
  [
    'emulator unreachable',
    refusal(503, 'EmulatorUnavailable', 'Local port did not answer'),
    ['The emulator did not answer.', 'Start the local emulator and retry.', 'Local port did not answer'],
  ],
  [
    'other refusal',
    refusal(400, 'InvalidArgument', 'Distribution ID rejected'),
    ['Could not load distribution.', 'InvalidArgument', 'Distribution ID rejected'],
  ],
  [
    'unreadable refusal',
    refusal(404, 'SyntaxError', 'SDK XML decoding failed'),
    ['Could not load distribution.', 'HTTP 404'],
  ],
])('renders the %s detail read failure and a Retry control', async (_kind, error, lines) => {
  read.mockRejectedValueOnce(error);
  renderApp(DETAIL);
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(retry).toBeEnabled();
  for (const line of lines) expect(screen.getByRole('region', { name: ID })).toHaveTextContent(line);
  expect(screen.queryByText(/SDK XML decoding failed|was not found in your local emulator/)).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(1);
});

it('names GetDistribution in the unavailable state without offering a retry after 501', async () => {
  read.mockRejectedValueOnce(refusal(501, 'NotImplemented'));
  renderApp(DETAIL);
  expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
  expect(screen.getByText(/501 Not Implemented for GetDistribution/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  expect(read).toHaveBeenCalledTimes(1);
});

it('replaces a recoverable detail failure with the fresh Retry result', async () => {
  read.mockRejectedValueOnce(refusal(503)).mockResolvedValueOnce(distribution());
  renderApp(DETAIL);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(ETAG)).toBeVisible();
  expect(screen.queryByText('Could not load distribution.')).not.toBeInTheDocument();
  expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }, { Id: ID }]);
});

it('keeps Delete unavailable while enabled, with disable guidance and no mutation', async () => {
  read.mockResolvedValueOnce(distribution({ Enabled: true }));
  renderApp(DETAIL);
  const trigger = await screen.findByRole('button', { name: 'Delete' });
  const content = createWrapper(screen.getByRole('region', { name: ID }));
  const alert = present(
    content
      .findAllAlerts()
      .find((item) => item.getElement().textContent?.includes('Disable this distribution before deleting it.')),
    'Disable guidance',
  );
  expect(alert.getElement()).toBeVisible();
  expect(within(alert.getElement()).getByRole('link', { name: 'Edit distribution' })).toHaveAttribute(
    'href',
    editDistributionPath(ID),
  );
  expect(trigger).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(trigger);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(remove).not.toHaveBeenCalled();
});

async function openDelete() {
  const trigger = await screen.findByRole('button', { name: 'Delete' });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog', { name: 'Delete distribution' });
  const modal = present(createWrapper().findModal(), 'Delete distribution dialog');
  const input = present(createWrapper(modal.findContent().getElement()).findInput(), 'Confirmation input');
  const confirm = within(present(modal.findFooter(), 'Confirmation footer').getElement()).getByRole('button', {
    name: 'Delete',
  });
  return { trigger, dialog, input, confirm };
}

it('offers the exact typing prompt for a disabled distribution even while deploying', async () => {
  read.mockResolvedValueOnce(distribution());
  renderApp(DETAIL);
  const { dialog, input, confirm } = await openDelete();
  expect(dialog).toHaveTextContent(`Delete distribution ${ID} from your local emulator?`);
  expect(input.findNativeInput().getElement()).toHaveAccessibleName(`Type ${ID} to confirm.`);
  expect(details().get('Status')?.getElement()).toHaveTextContent('InProgress');
  for (const invalid of [ID.slice(0, -1), ` ${ID}`, `${ID} `, ID.toLowerCase()]) {
    input.setInputValue(invalid);
    expect(confirm).toBeDisabled();
    fireEvent.keyDown(input.findNativeInput().getElement(), { key: 'Enter' });
  }
  expect(remove).not.toHaveBeenCalled();
  input.setInputValue(ID);
  expect(confirm).toBeEnabled();
});

it('cancels confirmation without deleting and returns focus to Delete', async () => {
  read.mockResolvedValueOnce(distribution());
  renderApp(DETAIL);
  const { dialog, input, trigger } = await openDelete();
  input.setInputValue(ID);
  click('Cancel', dialog);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText(ETAG)).toBeVisible();
  expect(trigger).toHaveFocus();
  expect(remove).not.toHaveBeenCalled();
});

it.each([
  [
    'superseded version',
    refusal(412, 'PreconditionFailed', 'The displayed version is stale'),
    ['The distribution changed. Reload it before saving or deleting.', 'The displayed version is stale'],
    true,
  ],
  [
    'distribution still enabled',
    refusal(409, 'DistributionNotDisabled', 'Distribution has not been disabled'),
    ['Refresh to check the distribution before trying again.', 'Distribution has not been disabled'],
    true,
  ],
  [
    'unrelated refusal',
    refusal(400, 'InvalidArgument', 'Cannot remove referenced distribution'),
    ['Could not delete distribution.', 'InvalidArgument', 'Cannot remove referenced distribution'],
    false,
  ],
])('retains the original confirmation and shows the %s without retrying', async (_kind, error, lines, blocked) => {
  read.mockResolvedValueOnce(distribution());
  remove.mockRejectedValueOnce(error);
  renderApp(DETAIL);
  const { dialog, input, confirm } = await openDelete();
  input.setInputValue(ID);
  fireEvent.click(confirm);
  await within(dialog).findByText(/DeleteDistribution failed/);
  for (const line of lines) expect(dialog).toHaveTextContent(line);
  expect(input.getInputValue()).toBe(ID);
  if (blocked) expect(confirm).toBeDisabled();
  else expect(confirm).toBeEnabled();
  expect(remove.mock.calls.map(([request]) => request)).toStrictEqual([{ Id: ID, IfMatch: ETAG }]);
  expect(screen.getByText(ETAG)).toBeVisible();
  expect(read).toHaveBeenCalledTimes(1);
  expect(list).not.toHaveBeenCalled();
});

it('names the unsupported operation and keeps Delete visible and unavailable on this visit', async () => {
  read.mockResolvedValue(distribution());
  remove.mockRejectedValueOnce(refusal(501, 'NotImplemented'));
  renderApp(DETAIL);
  const { dialog, input, confirm, trigger } = await openDelete();
  input.setInputValue(ID);
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
  expect(dialog).toHaveTextContent('The emulator answered 501 Not Implemented for DeleteDistribution.');
  expect(confirm).toBeDisabled();
  click('Cancel', dialog);
  expect(trigger).toBeVisible();
  expect(trigger).toHaveAttribute('aria-disabled', 'true');
  click('Refresh');
  expect(await screen.findByRole('button', { name: 'Delete' })).toHaveAttribute('aria-disabled', 'true');
  expect(remove).toHaveBeenCalledTimes(1);
});

it('sends one delete for the displayed ID and ETag while announcing progress, then hands success to a fresh list', async () => {
  const pending = hold();
  const freshList = hold();
  const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
  list.mockResolvedValueOnce(listing(ID, 'KEPT')).mockReturnValueOnce(freshList.promise);
  read.mockResolvedValueOnce(distribution());
  remove.mockReturnValueOnce(pending.promise);
  const { router } = renderApp(DISTRIBUTIONS_PATH);
  const content = await screen.findByRole('region', { name: 'Distributions' });
  fireEvent.click(await within(content).findByRole('link', { name: ID }));

  const { dialog, input, confirm } = await openDelete();
  input.setInputValue(ID);
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  fireEvent.keyDown(input.findNativeInput().getElement(), { key: 'Enter' });
  expect(confirm).toBeDisabled();
  expect(screen.getByText('Deleting…')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(remove.mock.calls.map(([request]) => request)).toStrictEqual([{ Id: ID, IfMatch: ETAG }]);

  await act(() => pending.resolve({}));
  expect(await screen.findByRole('heading', { name: 'Distributions', level: 1 })).toBeVisible();
  expect(screen.queryByRole('heading', { name: ID, level: 1 })).not.toBeInTheDocument();
  expect(screen.getByText('Loading distributions…')).toBeVisible();
  await act(() => freshList.resolve(listing('KEPT')));
  expect(await screen.findByRole('link', { name: 'KEPT' })).toBeVisible();
  const flash = present(createWrapper().findFlashbar(), 'Deletion success flash');
  expect(flash.getElement()).toHaveTextContent(`Deleted distribution ${ID} from your local emulator.`);
  expect(screen.queryByRole('link', { name: ID })).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(DISTRIBUTIONS_PATH);
  expect(list.mock.calls.map(([input]) => input)).toStrictEqual([{ MaxItems: 20 }, { MaxItems: 20 }]);
  for (const key of [DISTRIBUTIONS_KEY, distributionKey(ID), distributionConfigKey(ID)]) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey: key, refetchType: 'none' });
  }
});

it('holds delete success alongside a replacement list that fails immediately', async () => {
  read.mockResolvedValueOnce(distribution());
  remove.mockResolvedValueOnce({});
  list.mockRejectedValueOnce(refusal(503, 'EmulatorUnavailable', 'Connection closed before the list read'));
  renderApp(DETAIL);
  const { input, confirm } = await openDelete();
  input.setInputValue(ID);
  fireEvent.click(confirm);
  expect(await screen.findByText(/Connection closed before the list read/)).toBeVisible();
  const flash = present(createWrapper().findFlashbar(), 'Deletion success flash');
  expect(flash.getElement()).toHaveTextContent(`Deleted distribution ${ID} from your local emulator.`);
  expect(screen.queryByRole('heading', { name: ID, level: 1 })).not.toBeInTheDocument();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenCalledTimes(1);
});
