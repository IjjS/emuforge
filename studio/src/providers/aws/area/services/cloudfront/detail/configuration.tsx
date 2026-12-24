import './configuration.css';

import type { Distribution, DistributionConfig } from '@aws-sdk/client-cloudfront';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { colorBorderDividerDefault, spaceScaledXs } from '@cloudscape-design/design-tokens';
import { useId, useState, type ReactNode } from 'react';

import { ValueText } from '../../../components/value-text';

type Field = [name: string, value: unknown];

const labels: ReadonlyMap<string, string> = new Map([
  ['Aliases', 'Alternate domain names'],
  ['CacheBehaviors', 'Path behaviors'],
  ['DefaultCacheBehavior', 'Default behavior'],
  ['FieldLevelEncryptionId', 'Field-level encryption config'],
  ['HttpVersion', 'HTTP version'],
  ['IsIPV6Enabled', 'IPv6'],
  ['OriginGroups', 'Failover groups'],
  ['ViewerMtlsConfig', 'Viewer mTLS configuration'],
  ['OriginMtlsConfig', 'Origin mTLS configuration'],
]);

const labelWords: ReadonlyMap<string, string> = new Map([
  ['Arn', 'ARN'],
  ['Aws', 'AWS'],
  ['Ca', 'CA'],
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
      .replace(/\b(?:Cloud Front|[A-Z][a-z]+)\b/g, (word, offset: number) => {
        return labelWords.get(word) ?? (offset === 0 ? word : word.toLowerCase());
      })
  );
}

function MaskedHeaderValue({ value, headerNameId }: { value: string; headerNameId: string | undefined }) {
  const [visible, setVisible] = useState(false);
  return (
    <SpaceBetween size="xxs" direction="horizontal">
      {visible ? (
        <ValueText kind="name" value={value} />
      ) : (
        <span>
          <span aria-hidden="true">••••••••</span>
          <span className="cloudfront-header-mask-text">Hidden value</span>
        </span>
      )}
      <Button
        variant="inline-link"
        {...(headerNameId !== undefined && { ariaDescribedby: headerNameId })}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? 'Hide value' : 'Show value'}
      </Button>
    </SpaceBetween>
  );
}

function entryCount(count: number) {
  return count === 1 ? '1 entry' : `${count} entries`;
}

function settingList(name: string, items: unknown[], count = items.length) {
  return (
    <>
      <Box>
        {entryCount(count)}
        {items.length === 0 && count !== 0 && (
          <Box variant="span" color="text-body-secondary">
            {' · Items not returned'}
          </Box>
        )}
      </Box>
      {items.length > 0 && (
        <ol>
          {items.map((item: unknown, index) => (
            <li key={index}>
              <Box margin={{ bottom: 'xs' }}>{settingValue(name, item)}</Box>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function settingValue(name: string, value: unknown, headerNameId?: string): ReactNode {
  if (value === undefined || value === null || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
  if (typeof value === 'number') return <ValueText kind="fixed" value={String(value)} />;
  if (typeof value === 'string') {
    if (name === 'HeaderValue') return <MaskedHeaderValue value={value} headerNameId={headerNameId} />;
    return <ValueText kind={name === 'Comment' ? 'text' : 'name'} value={value} />;
  }
  if (Array.isArray(value)) return settingList(name, value);
  if (typeof value === 'object') {
    const { Quantity, Items, ...otherFields } = value as Record<string, unknown>;
    const count = typeof Quantity === 'number' ? Quantity : undefined;
    if (count !== undefined || Array.isArray(Items)) {
      const fields = Object.entries(otherFields);
      if (
        count === 0 &&
        (Items === undefined || (Array.isArray(Items) && Items.length === 0)) &&
        fields.length === 1 &&
        otherFields.Enabled === false
      ) {
        return '0 entries · Disabled';
      }
      return (
        <SpaceBetween size="xs">
          {Items === undefined || Array.isArray(Items) ? (
            settingList(name, Items ?? [], count)
          ) : (
            <>
              {count !== undefined && <Box>{entryCount(count)}</Box>}
              {settingValue(name, Items)}
            </>
          )}
          {fields.length > 0 && <NestedFields fields={fields} parent={name} />}
        </SpaceBetween>
      );
    }
    return <NestedFields fields={Object.entries(value)} parent={name} />;
  }
  return '-';
}

function settingLabel(name: string, parent?: string) {
  if (parent !== undefined && name === 'Enabled') {
    const context = parent === 'GrpcConfig' ? 'gRPC' : fieldLabel(parent);
    return `${context} enabled`;
  }
  if (parent === 'Cookies' && name === 'Forward') return 'Cookie forwarding';
  if (parent === 'Origins' && name === 'DomainName') return 'Origin domain';
  return fieldLabel(name);
}

function NestedFields({ fields, parent }: { fields: Field[]; parent: string }) {
  return (
    <div style={{ borderBlockStart: `2px solid ${colorBorderDividerDefault}`, paddingBlockStart: spaceScaledXs }}>
      <Fields fields={fields} parent={parent} />
    </div>
  );
}

function Fields({ fields, parent }: { fields: Field[]; parent?: string }) {
  const id = useId();
  if (fields.length === 0) return 'None';
  const simple: Field[] = [];
  const nested: Field[] = [];
  for (const field of fields) {
    const [, value] = field;
    (value !== null && typeof value === 'object' ? nested : simple).push(field);
  }
  const headerNameId = parent === 'CustomHeaders' && simple.some(([name]) => name === 'HeaderName') ? id : undefined;
  const pair = ([name, value]: Field) => {
    const renderedValue = settingValue(name, value, headerNameId);
    return {
      label: settingLabel(name, parent),
      value: name === 'HeaderName' && headerNameId ? <span id={headerNameId}>{renderedValue}</span> : renderedValue,
    };
  };

  return (
    <SpaceBetween size="s">
      {simple.length > 0 && <KeyValuePairs columns={3} minColumnWidth={160} items={simple.map(pair)} />}
      {nested.length > 0 && (
        <KeyValuePairs
          columns={1}
          items={nested.map((field) => {
            const { label, value } = pair(field);
            return {
              label: (
                <Box variant="span" fontSize="heading-s">
                  {label}
                </Box>
              ),
              value,
            };
          })}
        />
      )}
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

export function DistributionConfiguration({ distribution }: { distribution: Distribution }) {
  const config = distribution.DistributionConfig;
  const { ActiveTrustedSigners, ActiveTrustedKeyGroups, AliasICPRecordals } = distribution;
  const hasActiveSigners = [ActiveTrustedSigners, ActiveTrustedKeyGroups].some(
    (signers) => signers?.Enabled === true || (signers?.Items?.length ?? 0) > 0,
  );
  const signerFields: Field[] = [
    ['ActiveTrustedSigners', ActiveTrustedSigners],
    ['ActiveTrustedKeyGroups', ActiveTrustedKeyGroups],
    ['AliasICPRecordals', AliasICPRecordals],
  ];
  const signerSettings = signerFields.filter(([, value]) => value !== undefined);
  const configurationSections: [title: string, fields: Field[]][] = config
    ? Object.entries(sections).map(([title, fields]) => [title, fields.map((field) => [field, config[field]])])
    : [];
  if (signerSettings.length > 0 && (hasActiveSigners || config === undefined)) {
    const title = hasActiveSigners ? 'Signers and key groups' : 'Security and certificates';
    configurationSections.push([title, signerSettings]);
  }
  return (
    <>
      {config === undefined && <Container header={<Header variant="h2">Configuration</Header>}>-</Container>}
      {configurationSections.map(([title, fields]) => (
        <Container
          key={title}
          header={<Header variant="h2">{title}</Header>}
          footer={
            config !== undefined &&
            !hasActiveSigners &&
            title === 'Security and certificates' &&
            signerSettings.length > 0 ? (
              <Fields fields={signerSettings} />
            ) : undefined
          }
        >
          <Fields fields={fields} />
        </Container>
      ))}
    </>
  );
}
