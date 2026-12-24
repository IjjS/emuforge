import type {
  CustomOriginConfig,
  IpAddressType,
  OriginProtocolPolicy,
  SslProtocol,
  VpcOriginConfig,
} from '@aws-sdk/client-cloudfront';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Toggle from '@cloudscape-design/components/toggle';

import type { AreaConnection } from '../../../../components/emulator-line';
import {
  bucketChoices,
  certificateChoices,
  originControlChoices,
  originIdentityChoices,
  vpcOriginChoices,
} from '../../choices/sources';
import { FixedField, FixedMultiField, HeldField, NumberField, TextField } from './fields';
import {
  chooseIdentity,
  chooseS3Access,
  chooseS3Bucket,
  identityId,
  portLimits,
  s3Bucket,
  updateOrigin,
  withField,
  type OriginErrors,
  type OriginRow,
  type S3Access,
} from './origins-draft';

const PROTOCOLS: OriginProtocolPolicy[] = ['http-only', 'match-viewer', 'https-only'];
const SSL_PROTOCOLS: SslProtocol[] = ['SSLv3', 'TLSv1', 'TLSv1.1', 'TLSv1.2'];
const IP_TYPES: IpAddressType[] = ['ipv4', 'ipv6', 'dualstack'];
const ACCESS = [
  { value: 'none', label: 'None', description: 'Sends an empty origin access identity and omits the control.' },
  {
    value: 'identity',
    label: 'Origin access identity',
    description: 'Sends the selected CloudFront origin access identity.',
  },
  {
    value: 'control',
    label: 'Origin access control',
    description: 'Sends the selected S3 origin access control with an empty identity.',
  },
] satisfies { value: S3Access; label: string; description: string }[];

interface KindFieldsProps {
  row: OriginRow;
  connection: AreaConnection;
  errors: OriginErrors | undefined;
  onChange: (row: OriginRow) => void;
}

export function CustomFields({ row, connection, errors, onChange }: KindFieldsProps) {
  const { origin, starting } = row;
  const config = origin.CustomOriginConfig;
  if (!config) return null;
  const error = errors?.custom;
  const ssl = config.OriginSslProtocols;
  const handleConfig = (next: CustomOriginConfig) =>
    onChange(updateOrigin(row, { ...origin, CustomOriginConfig: next }));

  return (
    <SpaceBetween size="m">
      <ColumnLayout columns={2}>
        <NumberField
          label="HTTP port"
          value={config.HTTPPort}
          error={error?.httpPort}
          limits={portLimits}
          onChange={(value) => handleConfig(withField(config, 'HTTPPort', value))}
        />
        <NumberField
          label="HTTPS port"
          value={config.HTTPSPort}
          error={error?.httpsPort}
          limits={portLimits}
          onChange={(value) => handleConfig(withField(config, 'HTTPSPort', value))}
        />
      </ColumnLayout>
      <FixedField
        label="Origin protocol policy"
        options={PROTOCOLS.map((value) => ({
          value,
          label: value,
          description: `Sends ${value} as the origin protocol policy.`,
        }))}
        value={config.OriginProtocolPolicy}
        error={error?.protocol}
        onChange={(value) => handleConfig(withField(config, 'OriginProtocolPolicy', value))}
      />
      <Toggle
        checked={ssl !== undefined}
        onChange={({ detail }) =>
          handleConfig(withField(config, 'OriginSslProtocols', detail.checked ? { Quantity: 0, Items: [] } : undefined))
        }
      >
        Set origin SSL protocols
      </Toggle>
      {ssl && (
        <FixedMultiField
          label="Origin SSL protocols"
          placeholder="Choose origin SSL protocols"
          options={SSL_PROTOCOLS.map((value) => ({
            value,
            label: value,
            description: `Includes ${value} in the origin SSL protocol list.`,
          }))}
          values={ssl.Items ?? []}
          onChange={(items) =>
            handleConfig({ ...config, OriginSslProtocols: { ...ssl, Items: items, Quantity: items.length } })
          }
        />
      )}
      <FixedField
        label="IP address type"
        options={IP_TYPES.map((value) => ({
          value,
          label: value,
          description: `Sends ${value} as the origin IP address type.`,
        }))}
        value={config.IpAddressType}
        optional
        onChange={(value) => handleConfig(withField(config, 'IpAddressType', value))}
      />
      <ColumnLayout columns={2}>
        <NumberField
          label="Origin read timeout (seconds)"
          value={config.OriginReadTimeout}
          error={error?.readTimeout}
          onChange={(value) => handleConfig(withField(config, 'OriginReadTimeout', value))}
        />
        <NumberField
          label="Origin keepalive timeout (seconds)"
          value={config.OriginKeepaliveTimeout}
          error={error?.keepaliveTimeout}
          onChange={(value) => handleConfig(withField(config, 'OriginKeepaliveTimeout', value))}
        />
      </ColumnLayout>
      <HeldField
        label="Client certificate"
        connection={connection}
        source={certificateChoices(connection.engineOrigin)}
        starting={starting?.CustomOriginConfig?.OriginMtlsConfig?.ClientCertificateArn}
        value={config.OriginMtlsConfig?.ClientCertificateArn}
        error={error?.certificate}
        optional
        onChange={(value) =>
          handleConfig(
            withField(
              config,
              'OriginMtlsConfig',
              value === undefined ? undefined : { ...config.OriginMtlsConfig, ClientCertificateArn: value },
            ),
          )
        }
      />
    </SpaceBetween>
  );
}

export function S3BucketField({ row, connection, errors, onChange }: KindFieldsProps) {
  return (
    <HeldField
      label="S3 bucket"
      placeholder="Choose S3 bucket"
      connection={connection}
      source={bucketChoices(connection.engineOrigin)}
      starting={s3Bucket(row.starting?.DomainName)}
      value={s3Bucket(row.origin.DomainName)}
      error={errors?.domain}
      onChange={(value) => {
        if (value !== undefined) onChange(updateOrigin(row, chooseS3Bucket(row.origin, value)));
      }}
    />
  );
}

export function S3Fields({ row, connection, errors, onChange }: KindFieldsProps) {
  const { origin, access, starting } = row;
  const config = origin.S3OriginConfig;
  return (
    <SpaceBetween size="m">
      <FixedField
        label="S3 origin access"
        options={ACCESS}
        value={access}
        onChange={(value) => {
          if (value !== undefined) onChange(chooseS3Access(row, value));
        }}
      />
      {access === 'identity' && (
        <HeldField
          label="Origin access identity"
          connection={connection}
          source={originIdentityChoices(connection.engineOrigin)}
          starting={starting && identityId(starting)}
          value={identityId(origin)}
          error={errors?.s3?.identity}
          onChange={(value) => {
            if (value !== undefined) onChange(updateOrigin(row, chooseIdentity(origin, value)));
          }}
        />
      )}
      {access === 'control' && (
        <HeldField
          label="S3 origin access control"
          connection={connection}
          source={originControlChoices(connection.engineOrigin)}
          starting={starting?.OriginAccessControlId}
          value={origin.OriginAccessControlId}
          error={errors?.s3?.control}
          onChange={(value) => {
            if (value !== undefined && value !== origin.OriginAccessControlId) {
              onChange(
                updateOrigin(row, {
                  ...origin,
                  OriginAccessControlId: value,
                  S3OriginConfig: { ...config, OriginAccessIdentity: '' },
                }),
              );
            }
          }}
        />
      )}
      <NumberField
        label="Origin read timeout (seconds)"
        value={config?.OriginReadTimeout}
        error={errors?.s3?.readTimeout}
        onChange={(value) =>
          onChange(
            updateOrigin(row, {
              ...origin,
              S3OriginConfig: withField(config ?? { OriginAccessIdentity: '' }, 'OriginReadTimeout', value),
            }),
          )
        }
      />
    </SpaceBetween>
  );
}

export function VpcFields({ row, connection, errors, onChange }: KindFieldsProps) {
  const { origin, starting } = row;
  const config = origin.VpcOriginConfig;
  if (!config) return null;
  const error = errors?.vpc;
  const handleConfig = (next: VpcOriginConfig) => onChange(updateOrigin(row, { ...origin, VpcOriginConfig: next }));

  return (
    <SpaceBetween size="m">
      <HeldField
        label="VPC origin"
        placeholder="Choose VPC origin"
        connection={connection}
        source={vpcOriginChoices(connection.engineOrigin)}
        starting={starting?.VpcOriginConfig?.VpcOriginId}
        value={config.VpcOriginId}
        error={error?.id}
        onChange={(value) => handleConfig(withField(config, 'VpcOriginId', value))}
      />
      <TextField
        label="Owner account ID"
        value={config.OwnerAccountId}
        onChange={(value) => handleConfig(withField(config, 'OwnerAccountId', value || undefined))}
      />
      <ColumnLayout columns={2}>
        <NumberField
          label="Origin read timeout (seconds)"
          value={config.OriginReadTimeout}
          error={error?.readTimeout}
          onChange={(value) => handleConfig(withField(config, 'OriginReadTimeout', value))}
        />
        <NumberField
          label="Origin keepalive timeout (seconds)"
          value={config.OriginKeepaliveTimeout}
          error={error?.keepaliveTimeout}
          onChange={(value) => handleConfig(withField(config, 'OriginKeepaliveTimeout', value))}
        />
      </ColumnLayout>
    </SpaceBetween>
  );
}
