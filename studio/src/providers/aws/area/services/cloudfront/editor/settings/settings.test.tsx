import type { DistributionConfig } from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../../lib/aws/request';
import { NOT_IN_LIST } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceOption } from '../../../../components/use-paged-choices';
import type { HeldChoiceSource } from '../../choices/sources';
import {
  applySettings,
  createSettingsDraft,
  CustomErrorsEditor,
  GeneralSettingsEditor,
  GeoRestrictionsEditor,
  hasSettingsErrors,
  LoggingEditor,
  SecurityAssociationsEditor,
  settingsOutput,
  validateSettings,
  ViewerCertificateEditor,
} from './index';

const { readChoices } = vi.hoisted(() => ({ readChoices: vi.fn() }));

vi.mock(import('../../choices/sources'), async (importOriginal) => {
  const actual = await importOriginal();
  const fixture = (factory: (endpoint: string | undefined) => HeldChoiceSource) => (endpoint: string | undefined) => {
    const source = factory(endpoint);
    return {
      ...source,
      read: (_at: string, _text: string, token: string | undefined) => readChoices(source.operation, token),
    };
  };
  return {
    ...actual,
    bucketChoices: fixture(actual.bucketChoices),
    certificateChoices: fixture(actual.certificateChoices),
    serverCertificateChoices: fixture(actual.serverCertificateChoices),
    deploymentChoices: fixture(actual.deploymentChoices),
    connectionFunctionChoices: fixture(actual.connectionFunctionChoices),
    trustStoreChoices: fixture(actual.trustStoreChoices),
  };
});

const connection: AreaConnection = { result: undefined, engineOrigin: 'http://127.0.0.1:9111' };
const ACM = 'arn:aws:acm:us-east-1:000000000000:certificate/example';
const IAM = 'ASCATEST';
const BUCKET = 'cloudfront-logs';
const POLICY = 'deployment-policy';
const CONNECTION = 'connection-function';
const TRUST = 'trust-store';

const SOURCES = [
  ['Logging bucket', 'ListBuckets', BUCKET, 'Dec 23, 2026'],
  ['ACM certificate', 'ListCertificates', ACM, 'acm.example.test'],
  ['IAM certificate', 'ListServerCertificates', IAM, 'iam-example-certificate'],
  ['Continuous deployment policy', 'ListContinuousDeploymentPolicies', POLICY, 'staging.example.test'],
  ['Connection function', 'ListConnectionFunctions', CONNECTION, 'viewer-connection · LIVE'],
  ['Trust store', 'ListTrustStores', TRUST, 'viewer-trust · Active'],
] as const;

const BASE: DistributionConfig = {
  CallerReference: 'original-reference',
  Origins: { Quantity: 1, Items: [{ Id: 'origin', DomainName: 'origin.example.test' }] },
  DefaultCacheBehavior: { TargetOriginId: 'origin', ViewerProtocolPolicy: 'https-only' },
  Comment: 'Opening comment',
  Enabled: false,
  PriceClass: 'None',
};
const ACM_CERTIFICATE: DistributionConfig['ViewerCertificate'] = {
  CloudFrontDefaultCertificate: false,
  ACMCertificateArn: ACM,
  SSLSupportMethod: 'sni-only',
  MinimumProtocolVersion: 'TLSv1.2_2021',
  Certificate: ACM,
  CertificateSource: 'acm',
};

function listed(value: string, description: string): ChoiceOption {
  return { value, label: value, description };
}

function mount(starting?: DistributionConfig) {
  const saved = vi.fn();
  function Form() {
    const [draft, setDraft] = useState(() => createSettingsDraft(starting));
    const [submitted, setSubmitted] = useState(false);
    const errors = validateSettings(draft);
    const props = { draft, errors: submitted ? errors : {}, onChange: setDraft };
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(true);
          if (!hasSettingsErrors(errors)) saved(starting ? applySettings(starting, draft) : settingsOutput(draft));
        }}
      >
        <GeneralSettingsEditor {...props} />
        <GeoRestrictionsEditor {...props} />
        <ViewerCertificateEditor {...props} connection={connection} />
        <SecurityAssociationsEditor {...props} connection={connection} />
        <LoggingEditor {...props} connection={connection} />
        <CustomErrorsEditor {...props} />
        <button type="submit">Submit settings</button>
      </form>
    );
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Form />
    </QueryClientProvider>,
  );
  return saved;
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function submit() {
  click('Submit settings');
}

function findField(label: string) {
  return createWrapper(document.body)
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent?.trim() === label);
}

function field(label: string) {
  const result = findField(label);
  if (!result) throw new Error(`Missing field ${label}`);
  return result;
}

function select(label: string) {
  const control = createWrapper(field(label).getElement()).findSelect();
  if (!control) throw new Error(`Missing select for ${label}`);
  return control;
}

function enter(label: string, value: string) {
  const input = createWrapper(field(label).getElement()).findInput()?.findNativeInput().getElement();
  if (!input) throw new Error(`Missing input for ${label}`);
  fireEvent.change(input, { target: { value } });
}

function expectError(label: string, message: string) {
  expect(field(label).findError()?.getElement()).toHaveTextContent(message);
}

function choose(label: string, value: string) {
  const control = select(label);
  act(() => control.openDropdown());
  act(() => control.selectOptionByValue(value));
}

async function chooseHeld(label: string, value: string) {
  const control = select(label);
  await act(async () => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  await act(async () => control.selectOptionByValue(value));
}

function expectOptions(label: string, options: readonly string[]) {
  const control = select(label);
  act(() => control.openDropdown());
  const dropdown = control.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(options.length);
  for (const value of options) {
    const description = dropdown.findOptionByValue(value)?.findDescription()?.getElement();
    expect(description).toHaveTextContent(value === '' ? 'Leaves this setting out of the request.' : /^Sends .+\.$/);
  }
  act(() => control.closeDropdown());
}

const PRICE_CLASSES = ['PriceClass_100', 'PriceClass_200', 'PriceClass_All', 'None'] as const;
const HTTP_VERSIONS = ['http1.1', 'http2', 'http3', 'http2and3'] as const;
const PROTOCOLS = [
  'SSLv3',
  'TLSv1',
  'TLSv1_2016',
  'TLSv1.1_2016',
  'TLSv1.2_2018',
  'TLSv1.2_2019',
  'TLSv1.2_2021',
  'TLSv1.3_2025',
  'TLSv1.2_2025',
] as const;

beforeEach(() => {
  readChoices.mockReset();
  readChoices.mockImplementation(async (operation: string) => {
    const item = SOURCES.find(([, list]) => list === operation);
    if (item === undefined) throw new Error(`Unexpected operation ${operation}`);
    return { items: [listed(item[2], item[3])] };
  });
});

describe('R6 settings sections', () => {
  it.each(['create', 'edit'] as const)('exposes the offered fields on %s', (mode) => {
    mount(
      mode === 'edit'
        ? {
            ...BASE,
            CacheTagConfig: { HeaderName: 'Cache-Tag' },
            Logging: { Enabled: false },
            Restrictions: { GeoRestriction: { RestrictionType: 'whitelist', Quantity: 1, Items: ['US'] } },
            CustomErrorResponses: { Quantity: 1, Items: [{ ErrorCode: 404 }] },
            ViewerCertificate: ACM_CERTIFICATE,
            Aliases: { Quantity: 1, Items: ['viewer.example.test'] },
            ViewerMtlsConfig: { Mode: 'required', TrustStoreConfig: { TrustStoreId: TRUST } },
          }
        : undefined,
    );

    if (mode === 'create') {
      click('Set cache tag header');
      click('Set logging');
      choose('Restriction type', 'whitelist');
      click('Add location');
      click('Add custom error');
      choose('Certificate source', 'acm');
      click('Add alias');
      click('Set viewer mTLS');
      click('Set trust store');
    }
    for (const label of [
      'Enabled',
      'Comment',
      'Default root object',
      'Price class',
      'HTTP version',
      'IPv6',
      'Cache tag header',
      'Logging enabled',
      'Logging bucket',
      'Include cookies',
      'Logging prefix',
      'Restriction type',
      'Location 1',
      'Error code 1',
      'Response page path 1',
      'Response code 1',
      'Error caching minimum TTL 1',
      'Certificate source',
      'ACM certificate',
      'Alias 1',
      'SSL support method',
      'Minimum protocol version',
      'Continuous deployment policy',
      'Connection function',
      'Viewer mTLS mode',
      'Trust store',
      'Advertise trust store CA names',
      'Ignore certificate expiry',
    ]) {
      expect(findField(label)).toBeDefined();
    }

    for (const label of [
      'Caller reference',
      'Tags',
      'Quantity',
      'Web ACL',
      'Web ACL ID',
      'Anycast IP list',
      'Staging',
      'Connection mode',
      'Tenant config',
      'Viewer certificate ID',
      'Certificate',
    ]) {
      expect(findField(label)).toBeUndefined();
    }
  });

  it('offers the R6 fixed sets and describes each option', () => {
    mount();
    expectOptions('Enabled', ['true', 'false']);
    expectOptions('Price class', ['', ...PRICE_CLASSES]);
    expectOptions('HTTP version', ['', ...HTTP_VERSIONS]);
    expectOptions('IPv6', ['', 'true', 'false']);
    expectOptions('Restriction type', ['', 'none', 'whitelist', 'blacklist']);
    expectOptions('Certificate source', ['', 'cloudfront', 'acm', 'iam']);
    choose('Certificate source', 'acm');
    expectOptions('SSL support method', ['', 'sni-only', 'vip', 'static-ip']);
    expectOptions('Minimum protocol version', ['', ...PROTOCOLS]);
    click('Set logging');
    expectOptions('Logging enabled', ['', 'true', 'false']);
    expectOptions('Include cookies', ['', 'true', 'false']);
    click('Set viewer mTLS');
    expectOptions('Viewer mTLS mode', ['', 'required', 'optional', 'passthrough']);
    click('Set trust store');
    expectOptions('Advertise trust store CA names', ['', 'true', 'false']);
    expectOptions('Ignore certificate expiry', ['', 'true', 'false']);
  });

  it('requires an explicit Enabled selection', () => {
    const saved = mount();
    expect(field('Enabled').findDescription()?.getElement()).toHaveTextContent(
      'Choose true or false. A selection is required.',
    );
    submit();
    expectError('Enabled', 'Choose whether to enable the distribution.');
    expect(saved).not.toHaveBeenCalled();
  });

  it('omits all unset optional settings on create and sends an empty comment', () => {
    const saved = mount();
    choose('Enabled', 'false');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ Comment: '', Enabled: false });
  });

  it('blocks edit with a missing update-only price class', () => {
    const saved = mount({ ...BASE, PriceClass: undefined });
    expectOptions('Price class', PRICE_CLASSES);
    submit();
    expectError('Price class', 'Missing required value: PriceClass.');
    expect(saved).not.toHaveBeenCalled();
  });

  it.each([
    ['Comment', 'Comment', 128],
    ['Default root object', 'DefaultRootObject', 255],
  ] as const)('shows the %s limit and accepts that length', (label, property, limit) => {
    const saved = mount();
    choose('Enabled', 'true');
    expect(field(label).findConstraint()?.getElement()).toHaveTextContent(`Up to ${limit} characters.`);
    enter(label, 'x'.repeat(limit));
    submit();
    expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ [property]: 'x'.repeat(limit) }));
    saved.mockClear();
    enter(label, 'x'.repeat(limit + 1));
    submit();
    expectError(label, `Use at most ${limit} characters.`);
    expect(field(label).findConstraint()?.getElement()).toHaveTextContent(`Up to ${limit} characters.`);
    expect(saved).not.toHaveBeenCalled();
  });

  it.each(PRICE_CLASSES)('sends price class %s as its own literal', (priceClass) => {
    const saved = mount();
    choose('Enabled', 'true');
    choose('Price class', priceClass);
    submit();
    expect(saved).toHaveBeenLastCalledWith({ Comment: '', Enabled: true, PriceClass: priceClass });
    choose('Price class', '');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ Comment: '', Enabled: true });
  });

  it.each(HTTP_VERSIONS)('sends %s with explicit false IPv6', (httpVersion) => {
    const saved = mount();
    choose('Enabled', 'true');
    choose('HTTP version', httpVersion);
    choose('IPv6', 'false');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      Comment: '',
      Enabled: true,
      HttpVersion: httpVersion,
      IsIPV6Enabled: false,
    });
  });

  it('requires the header name when included, sends it, and clears the whole structure', () => {
    const saved = mount(BASE);
    click('Set cache tag header');
    submit();
    expectError('Cache tag header', 'Enter a cache tag header name.');
    expect(saved).not.toHaveBeenCalled();
    enter('Cache tag header', 'Cache-Tag');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ ...BASE, CacheTagConfig: { HeaderName: 'Cache-Tag' } });
    click('Clear cache tag header');
    submit();
    expect(saved).toHaveBeenLastCalledWith(BASE);
  });

  it('clears a saved cache tag header and explicitly removes the root object', () => {
    const saved = mount({ ...BASE, CacheTagConfig: { HeaderName: 'Cache-Tag' }, DefaultRootObject: 'index.html' });
    click('Clear cache tag header');
    enter('Default root object', '');
    submit();
    expect(saved.mock.lastCall?.[0]).not.toHaveProperty('CacheTagConfig');
    expect(saved.mock.lastCall?.[0]).not.toHaveProperty('DefaultRootObject');
  });
});

describe('logging', () => {
  it('sends false alone when the other logging members are unset', () => {
    const saved = mount();
    choose('Enabled', 'false');
    click('Set logging');
    choose('Logging enabled', 'false');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ Comment: '', Enabled: false, Logging: { Enabled: false } });
  });

  it('chooses a bucket by name and date and sends its derived domain with flags and prefix', async () => {
    const saved = mount();
    choose('Enabled', 'true');
    click('Set logging');
    choose('Logging enabled', 'true');
    choose('Include cookies', 'false');
    enter('Logging prefix', 'edge/');
    await chooseHeld('Logging bucket', BUCKET);
    expect(select('Logging bucket').findTrigger().getElement()).toHaveTextContent('Dec 23, 2026');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      Comment: '',
      Enabled: true,
      Logging: { Enabled: true, IncludeCookies: false, Bucket: `${BUCKET}.s3.amazonaws.com`, Prefix: 'edge/' },
    });
  });

  it('removes a saved logging structure and its children', () => {
    const saved = mount({
      ...BASE,
      Logging: { Enabled: true, IncludeCookies: false, Bucket: `${BUCKET}.s3.amazonaws.com`, Prefix: 'edge/' },
    });
    click('Clear logging');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(BASE);
  });
});

describe('clearing optional settings', () => {
  const absent = { ...BASE, Logging: { Enabled: false } };
  const empty = {
    ...absent,
    DefaultRootObject: '',
    Logging: { ...absent.Logging, Bucket: '', Prefix: '' },
    ContinuousDeploymentPolicyId: '',
  };

  it.each([
    { name: 'restores stored empty strings', starting: empty, expected: empty },
    { name: 'restores absent fields', starting: absent, expected: absent },
    {
      name: 'removes previously nonempty values',
      starting: {
        ...absent,
        DefaultRootObject: 'original.html',
        Logging: { ...absent.Logging, Bucket: 'original.s3.amazonaws.com', Prefix: 'original/' },
        ContinuousDeploymentPolicyId: 'original-policy',
      },
      expected: absent,
    },
    {
      name: 'omits cleared values on create',
      starting: undefined,
      expected: { Comment: '', Enabled: false, Logging: { Enabled: false } },
    },
  ])('$name', async ({ starting, expected }) => {
    const saved = mount(starting);
    if (starting === undefined) {
      choose('Enabled', 'false');
      click('Set logging');
      choose('Logging enabled', 'false');
    }
    enter('Default root object', 'index.html');
    enter('Logging prefix', 'edge/');
    await chooseHeld('Logging bucket', BUCKET);
    await chooseHeld('Continuous deployment policy', POLICY);
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      ...expected,
      DefaultRootObject: 'index.html',
      Logging: { ...expected.Logging, Bucket: `${BUCKET}.s3.amazonaws.com`, Prefix: 'edge/' },
      ContinuousDeploymentPolicyId: POLICY,
    });

    enter('Default root object', '');
    enter('Logging prefix', '');
    await chooseHeld('Logging bucket', '');
    await chooseHeld('Continuous deployment policy', '');
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(saved.mock.lastCall?.[0]).toStrictEqual(expected);
  });
});

describe('geo restrictions', () => {
  it('sends none with zero locations and can remove the entire structure', () => {
    const saved = mount({
      ...BASE,
      Restrictions: { GeoRestriction: { RestrictionType: 'whitelist', Quantity: 1, Items: ['US'] } },
    });
    choose('Restriction type', 'none');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      ...BASE,
      Restrictions: { GeoRestriction: { RestrictionType: 'none', Quantity: 0 } },
    });
    choose('Restriction type', '');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(BASE);
  });

  it.each(['whitelist', 'blacklist'] as const)('counts and preserves ordered uppercase locations for %s', (type) => {
    const saved = mount();
    choose('Enabled', 'true');
    choose('Restriction type', type);
    click('Add location');
    enter('Location 1', 'kr');
    click('Add location');
    enter('Location 2', 'US');
    click('Add location');
    enter('Location 3', 'KR');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      Comment: '',
      Enabled: true,
      Restrictions: { GeoRestriction: { RestrictionType: type, Quantity: 3, Items: ['KR', 'US', 'KR'] } },
    });
  });

  it('requires locations and shows the format error inline', () => {
    const saved = mount();
    choose('Enabled', 'true');
    choose('Restriction type', 'whitelist');
    submit();
    expectError('Locations', 'Add at least one location.');
    click('Add location');
    enter('Location 1', 'USA');
    submit();
    expectError('Location 1', 'Enter a two-letter uppercase location code.');
    expect(saved).not.toHaveBeenCalled();
  });
});

describe('custom error responses', () => {
  it('sends count, order, repeated codes, optional response independently, and zero TTL', () => {
    const saved = mount();
    choose('Enabled', 'false');
    click('Add custom error');
    enter('Error code 1', '404');
    enter('Response page path 1', '/missing.html');
    enter('Error caching minimum TTL 1', '0');
    click('Add custom error');
    enter('Error code 2', '404');
    enter('Response code 2', '302');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      Comment: '',
      Enabled: false,
      CustomErrorResponses: {
        Quantity: 2,
        Items: [
          { ErrorCode: 404, ResponsePagePath: '/missing.html', ErrorCachingMinTTL: 0 },
          { ErrorCode: 404, ResponseCode: '302' },
        ],
      },
    });
  });

  it.each([
    ['Error code 1', '', 'Enter an error code.'],
    ['Error code 1', '404.5', 'Enter a whole number for the error code.'],
    ['Response page path 1', 'missing.html', 'Start the response page path with /.'],
    ['Response code 1', 'invalid', 'Enter a numeric response code.'],
    ['Error caching minimum TTL 1', '-1', 'Enter a whole number of seconds, 0 or greater.'],
  ])('validates %s with the value %j', (label, value, message) => {
    const saved = mount();
    choose('Enabled', 'false');
    click('Add custom error');
    enter('Error code 1', '404');
    enter(label, value);
    submit();
    expectError(label, message);
    expect(saved).not.toHaveBeenCalled();
  });

  it('omits a saved response structure after removing the last row', () => {
    const saved = mount({
      ...BASE,
      CustomErrorResponses: { Quantity: 1, Items: [{ ErrorCode: 503, ResponseCode: '200', ErrorCachingMinTTL: 0 }] },
    });
    click('Remove custom error 1');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(BASE);
  });
});

describe('viewer certificate', () => {
  it('sets the default certificate without offering custom fields', () => {
    const saved = mount();
    choose('Enabled', 'true');
    choose('Certificate source', 'cloudfront');
    expect(findField('Minimum protocol version')).toBeUndefined();
    expect(findField('SSL support method')).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Add alias' })).not.toBeInTheDocument();
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      Comment: '',
      Enabled: true,
      ViewerCertificate: { CloudFrontDefaultCertificate: true },
    });
  });

  it.each([
    ['acm', 'ACM certificate', ACM, 'ACMCertificateArn'],
    ['iam', 'IAM certificate', IAM, 'IAMCertificateId'],
  ] as const)(
    'requires the %s choice, then sends only its identifier and the configured TLS settings',
    async (source, label, id, fieldName) => {
      const saved = mount();
      choose('Enabled', 'true');
      choose('Certificate source', source);
      submit();
      expectError(label, `Choose an ${source.toUpperCase()} certificate for ${source.toUpperCase()}.`);
      expect(saved).not.toHaveBeenCalled();
      await chooseHeld(label, id);
      choose('SSL support method', 'static-ip');
      choose('Minimum protocol version', 'TLSv1.3_2025');
      submit();
      expect(saved.mock.lastCall?.[0]).toStrictEqual({
        Comment: '',
        Enabled: true,
        ViewerCertificate: {
          CloudFrontDefaultCertificate: false,
          [fieldName]: id,
          SSLSupportMethod: 'static-ip',
          MinimumProtocolVersion: 'TLSv1.3_2025',
        },
      });
    },
  );

  it('allows 100 aliases and blocks adding a 101st', () => {
    const existing = Array.from({ length: 99 }, (_, index) => `alias-${index}.example.test`);
    const saved = mount({ ...BASE, ViewerCertificate: ACM_CERTIFICATE, Aliases: { Quantity: 99, Items: existing } });
    click('Add alias');
    enter('Alias 100', 'last.example.test');
    expect(screen.getByRole('button', { name: 'Add alias' })).toBeDisabled();
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      ...BASE,
      ViewerCertificate: ACM_CERTIFICATE,
      Aliases: { Quantity: 100, Items: [...existing, 'last.example.test'] },
    });
  });

  it('blocks a return to the default certificate until aliases are cleared', () => {
    const saved = mount({
      ...BASE,
      ViewerCertificate: ACM_CERTIFICATE,
      Aliases: { Quantity: 1, Items: ['viewer.example.test'] },
    });
    choose('Certificate source', 'cloudfront');
    submit();
    expectError('Aliases', 'Clear the aliases before using the default certificate.');
    expect(saved).not.toHaveBeenCalled();
    expect(findField('Alias 1')).toBeUndefined();
    click('Clear aliases');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      ...BASE,
      ViewerCertificate: { CloudFrontDefaultCertificate: true },
    });
  });

  it('omits the cleared certificate structure and its children', () => {
    const saved = mount({ ...BASE, ViewerCertificate: ACM_CERTIFICATE });
    choose('Certificate source', '');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(BASE);
  });

  it('drops obsolete ACM mirrors when switching to IAM and requires a new selection', async () => {
    const saved = mount({ ...BASE, ViewerCertificate: ACM_CERTIFICATE });
    choose('Certificate source', 'iam');
    expect(findField('ACM certificate')).toBeUndefined();
    submit();
    expectError('IAM certificate', 'Choose an IAM certificate for IAM.');
    expect(saved).not.toHaveBeenCalled();
    await chooseHeld('IAM certificate', IAM);
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      ...BASE,
      ViewerCertificate: {
        CloudFrontDefaultCertificate: false,
        IAMCertificateId: IAM,
        SSLSupportMethod: 'sni-only',
        MinimumProtocolVersion: 'TLSv1.2_2021',
      },
    });
  });

  it('restores the original ACM choice and its mirrors after returning from IAM', async () => {
    const saved = mount({ ...BASE, ViewerCertificate: ACM_CERTIFICATE });
    choose('Certificate source', 'iam');
    await chooseHeld('IAM certificate', IAM);
    choose('Certificate source', 'acm');
    expect(select('ACM certificate').findTrigger().getElement()).toHaveTextContent(ACM);
    expect(findField('IAM certificate')).toBeUndefined();
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...BASE, ViewerCertificate: ACM_CERTIFICATE });
  });

  it('preserves legacy mirrors when another field changes', () => {
    const saved = mount({ ...BASE, ViewerCertificate: ACM_CERTIFICATE });
    enter('Comment', 'Updated');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...BASE, Comment: 'Updated', ViewerCertificate: ACM_CERTIFICATE });
  });
});

describe('security associations', () => {
  it('sends the selected deployment policy and connection function IDs', async () => {
    const saved = mount(BASE);
    await chooseHeld('Continuous deployment policy', POLICY);
    await chooseHeld('Connection function', CONNECTION);
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      ...BASE,
      ContinuousDeploymentPolicyId: POLICY,
      ConnectionFunctionAssociation: { Id: CONNECTION },
    });
  });

  it('omits a newly enabled viewer mTLS structure with no settings', () => {
    const saved = mount();
    choose('Enabled', 'false');
    click('Set viewer mTLS');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ Comment: '', Enabled: false });
  });

  it('omits viewer mTLS when its only mode is cleared', () => {
    const saved = mount({ ...BASE, ViewerMtlsConfig: { Mode: 'optional' } });
    choose('Viewer mTLS mode', '');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(BASE);
  });

  it('keeps a trust store with false flags and no mode until the store is cleared', async () => {
    const saved = mount(BASE);
    click('Set viewer mTLS');
    click('Set trust store');
    await chooseHeld('Trust store', TRUST);
    choose('Advertise trust store CA names', 'false');
    choose('Ignore certificate expiry', 'false');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({
      ...BASE,
      ViewerMtlsConfig: {
        TrustStoreConfig: { TrustStoreId: TRUST, AdvertiseTrustStoreCaNames: false, IgnoreCertificateExpiry: false },
      },
    });

    click('Clear trust store');
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(saved.mock.lastCall?.[0]).toStrictEqual(BASE);
  });

  it('preserves an untouched external empty viewer mTLS structure until explicitly cleared', () => {
    const saved = mount({ ...BASE, ViewerMtlsConfig: {} });
    enter('Comment', 'Updated');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...BASE, Comment: 'Updated', ViewerMtlsConfig: {} });

    click('Clear viewer mTLS');
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...BASE, Comment: 'Updated' });
  });

  it.each([
    { label: 'stored empty', starting: { ...BASE, ViewerMtlsConfig: {} } },
    { label: 'absent', starting: BASE },
  ])('restores $label viewer mTLS after setting and clearing its mode', ({ starting }) => {
    const saved = mount(starting);
    if (starting.ViewerMtlsConfig === undefined) click('Set viewer mTLS');
    choose('Viewer mTLS mode', 'optional');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...starting, ViewerMtlsConfig: { Mode: 'optional' } });

    choose('Viewer mTLS mode', '');
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(saved.mock.lastCall?.[0]).toStrictEqual(starting);
  });

  it.each(['required', 'optional', 'passthrough'])(
    'sends %s mTLS mode, trust store ID and both trust flags',
    async (mode) => {
      const saved = mount(BASE);
      click('Set viewer mTLS');
      choose('Viewer mTLS mode', mode);
      click('Set trust store');
      submit();
      expectError('Trust store', 'Choose a trust store.');
      expect(saved).not.toHaveBeenCalled();
      await chooseHeld('Trust store', TRUST);
      choose('Advertise trust store CA names', 'false');
      choose('Ignore certificate expiry', 'true');
      submit();
      expect(saved.mock.lastCall?.[0]).toStrictEqual({
        ...BASE,
        ViewerMtlsConfig: {
          Mode: mode,
          TrustStoreConfig: { TrustStoreId: TRUST, AdvertiseTrustStoreCaNames: false, IgnoreCertificateExpiry: true },
        },
      });
    },
  );

  it('clears the selected associations and the mTLS structure without retaining flags', async () => {
    const saved = mount({
      ...BASE,
      ContinuousDeploymentPolicyId: POLICY,
      ConnectionFunctionAssociation: { Id: CONNECTION },
      ViewerMtlsConfig: {
        Mode: 'required',
        TrustStoreConfig: { TrustStoreId: TRUST, AdvertiseTrustStoreCaNames: true, IgnoreCertificateExpiry: false },
      },
    });
    await chooseHeld('Continuous deployment policy', '');
    await chooseHeld('Connection function', '');
    click('Clear trust store');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...BASE, ViewerMtlsConfig: { Mode: 'required' } });
    click('Clear viewer mTLS');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(BASE);
  });

  it('keeps unoffered external fields and unusual combinations through an unrelated change', () => {
    const starting: DistributionConfig = {
      ...BASE,
      WebACLId: 'external-acl',
      AnycastIpListId: 'external-anycast',
      Staging: false,
      ConnectionMode: 'direct',
      ViewerCertificate: { ...ACM_CERTIFICATE, IAMCertificateId: IAM },
      Aliases: { Quantity: 2, Items: ['duplicate.example.test', 'duplicate.example.test'] },
      Logging: { Enabled: false, Bucket: 'external.example.test', Prefix: '' },
      Restrictions: { GeoRestriction: { RestrictionType: 'none', Quantity: 0 } },
    };
    const saved = mount(starting);
    enter('Comment', 'Only the comment changed');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...starting, Comment: 'Only the comment changed' });
  });
});

function startingFor(label: string): DistributionConfig {
  switch (label) {
    case 'Logging bucket':
      return { ...BASE, Logging: { Bucket: `${BUCKET}.s3.amazonaws.com` } };
    case 'ACM certificate':
      return { ...BASE, ViewerCertificate: ACM_CERTIFICATE };
    case 'IAM certificate':
      return { ...BASE, ViewerCertificate: { IAMCertificateId: IAM } };
    case 'Continuous deployment policy':
      return { ...BASE, ContinuousDeploymentPolicyId: POLICY };
    case 'Connection function':
      return { ...BASE, ConnectionFunctionAssociation: { Id: CONNECTION } };
    default:
      return { ...BASE, ViewerMtlsConfig: { TrustStoreConfig: { TrustStoreId: TRUST } } };
  }
}

describe.each(SOURCES)('%s held choice', (label, operation, value, description) => {
  it('selects the stored value and shows the listed description', async () => {
    mount(startingFor(label));
    const control = select(label);
    await act(async () => control.openDropdown());
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent(description));
    expect(control.findDropdown().findOptionByValue(value)).not.toBeNull();
  });

  it('marks a missing value after page exhaustion and retains it until replaced', async () => {
    readChoices.mockImplementation(async (_operation: string, token: string | undefined) =>
      token === undefined
        ? { items: [listed('other', 'First page')], next: 'next' }
        : { items: [listed('replacement', 'Second page')] },
    );
    const starting = startingFor(label);
    const saved = mount(starting);
    const control = select(label);
    await act(async () => control.openDropdown());
    await screen.findByRole('button', { name: 'Load more' });
    expect(control.findTrigger().getElement()).not.toHaveTextContent(NOT_IN_LIST);
    await act(async () => click('Load more'));
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent(NOT_IN_LIST));
    expect(control.findTrigger().getElement()).toHaveTextContent(value);
    await act(async () => control.closeDropdown());
    enter('Comment', 'Preserve the missing value');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual({ ...starting, Comment: 'Preserve the missing value' });
  });

  it('keeps the stored selection when a read fails and offers Retry', async () => {
    readChoices.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'Unavailable' }));
    const starting = startingFor(label);
    const saved = mount(starting);
    const control = select(label);
    await act(async () => control.openDropdown());
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(control.findTrigger().getElement()).toHaveTextContent(value);
    expect(control.findTrigger().getElement()).not.toHaveTextContent(NOT_IN_LIST);
    await act(async () => fireEvent.click(retry));
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent(description));
    await act(async () => control.closeDropdown());
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(starting);
  });
});
