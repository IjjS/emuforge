import type { Distribution, DistributionConfig } from '@aws-sdk/client-cloudfront';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { ValueText } from '../../../components/value-text';

type Field = [name: string, value: unknown];

const labels: ReadonlyMap<string, string> = new Map([
  ['Aliases', 'Alternate domain names'],
  ['CacheBehaviors', 'Path behaviors'],
  ['DefaultCacheBehavior', 'Default behavior'],
  ['HttpVersion', 'HTTP version'],
  ['IsIPV6Enabled', 'IPv6'],
  ['OriginGroups', 'Failover groups'],
  ['ViewerMtlsConfig', 'Viewer mTLS configuration'],
  ['OriginMtlsConfig', 'Origin mTLS configuration'],
]);

const labelWords: ReadonlyMap<string, string> = new Map([
  ['Arn', 'ARN'],
  ['Aws', 'AWS'],
  ['Cloud Front', 'CloudFront'],
  ['Dns', 'DNS'],
  ['Grpc', 'gRPC'],
  ['Http', 'HTTP'],
  ['Https', 'HTTPS'],
  ['Icp', 'ICP'],
  ['Id', 'ID'],
  ['Ip', 'IP'],
  ['Ssl', 'SSL'],
  ['Vpc', 'VPC'],
]);

function fieldLabel(name: string): string {
  return (
    labels.get(name) ??
    name
      .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/\b(Cloud Front|[A-Z][a-z]+)\b/g, (word) => labelWords.get(word) ?? word)
  );
}

function MaskedHeaderValue({ value }: { value: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <SpaceBetween size="xxs" direction="horizontal">
      {visible ? <ValueText kind="name" value={value} /> : <span aria-label="Hidden value">••••••••</span>}
      <Button variant="inline-link" onClick={() => setVisible((current) => !current)}>
        {visible ? 'Hide value' : 'Show value'}
      </Button>
    </SpaceBetween>
  );
}

function settingValue(name: string, value: unknown): ReactNode {
  if (value === undefined || value === null || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
  if (typeof value === 'number') return <ValueText kind="fixed" value={String(value)} />;
  if (typeof value === 'string') {
    if (name === 'HeaderValue') return <MaskedHeaderValue value={value} />;
    return <ValueText kind={name === 'Comment' ? 'text' : 'name'} value={value} />;
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? (
      'None'
    ) : (
      <ol>
        {value.map((item: unknown, index) => (
          <li key={index}>
            <Box margin={{ bottom: 'xs' }}>{settingValue(name, item)}</Box>
          </li>
        ))}
      </ol>
    );
  }
  if (typeof value === 'object') {
    const { Quantity, Items, ...otherFields } = value as Record<string, unknown>;
    if (typeof Quantity === 'number' || Array.isArray(Items)) {
      const fields = Object.entries(otherFields);
      return (
        <SpaceBetween size="xs">
          {fields.length > 0 && <Fields fields={fields} />}
          {typeof Quantity === 'number' && <Box>{Quantity === 1 ? '1 entry' : `${Quantity} entries`}</Box>}
          {settingValue(name, Items ?? (Quantity === 0 ? [] : undefined))}
        </SpaceBetween>
      );
    }
    return <Fields fields={Object.entries(value)} />;
  }
  return '-';
}

function Fields({ fields }: { fields: Field[] }) {
  if (fields.length === 0) return 'None';
  const simple: Field[] = [];
  const nested: Field[] = [];
  for (const field of fields) {
    const [, value] = field;
    (value !== null && typeof value === 'object' ? nested : simple).push(field);
  }
  const pair = ([name, value]: Field) => ({ label: fieldLabel(name), value: settingValue(name, value) });

  return (
    <SpaceBetween size="s">
      {simple.length > 0 && <KeyValuePairs columns={3} items={simple.map(pair)} />}
      {nested.length > 0 && <KeyValuePairs items={nested.map(pair)} />}
    </SpaceBetween>
  );
}

const sections = {
  General: [
    'Comment',
    'Aliases',
    'DefaultRootObject',
    'PriceClass',
    'HttpVersion',
    'IsIPV6Enabled',
    'ContinuousDeploymentPolicyId',
    'AnycastIpListId',
    'ConnectionFunctionAssociation',
    'TenantConfig',
  ],
  'Origins and failover': ['Origins', 'OriginGroups'],
  'Cache behaviors': ['DefaultCacheBehavior', 'CacheBehaviors', 'CacheTagConfig'],
  'Security and certificates': ['ViewerCertificate', 'ViewerMtlsConfig', 'WebACLId', 'Restrictions'],
  'Logging and errors': ['Logging', 'CustomErrorResponses'],
} satisfies Record<string, (keyof DistributionConfig)[]>;

function hasSettingValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (typeof value === 'object') return Object.values(value).some(hasSettingValue);
  return true;
}

export function DistributionConfiguration({ distribution }: { distribution: Distribution }) {
  const config = distribution.DistributionConfig;
  const signerFields: Field[] = [
    ['ActiveTrustedSigners', distribution.ActiveTrustedSigners],
    ['ActiveTrustedKeyGroups', distribution.ActiveTrustedKeyGroups],
    ['AliasICPRecordals', distribution.AliasICPRecordals],
  ];
  const signerSettings = signerFields.filter(([, value]) => hasSettingValue(value));
  return (
    <>
      {config === undefined ? (
        <Container header={<Header variant="h2">Configuration</Header>}>-</Container>
      ) : (
        Object.entries(sections).map(([title, fields]) => (
          <Container key={title} header={<Header variant="h2">{title}</Header>}>
            <Fields fields={fields.map((field) => [field, config[field]])} />
          </Container>
        ))
      )}
      {signerSettings.length > 0 && (
        <Container header={<Header variant="h2">Signers and key groups</Header>}>
          <Fields fields={signerSettings} />
        </Container>
      )}
    </>
  );
}
