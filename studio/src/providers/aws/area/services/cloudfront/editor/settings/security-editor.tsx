import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../../components/emulator-line';
import {
  certificateChoices,
  connectionFunctionChoices,
  deploymentChoices,
  serverCertificateChoices,
  trustStoreChoices,
} from '../../choices/sources';
import { BooleanField, HeldBehaviorField, ListRows, OptionSection } from '../behaviors/behavior-fields';
import { settings } from '../behaviors/fixed-options';
import { FixedField, TextField } from '../origins/fields';
import { withField } from '../origins/origins-draft';
import {
  chooseCertificate,
  chooseCertificateSource,
  MAX_ALIASES,
  preserveStartingEmpty,
  withSettingsField,
  type CertificateSource,
} from './settings-draft';
import type { SettingsSectionProps } from './settings-fields';

const CERTIFICATE_SOURCES: readonly { value: CertificateSource; label: string; description: string }[] = [
  {
    value: 'cloudfront',
    label: 'CloudFront default',
    description: 'Sends true for the CloudFront default certificate.',
  },
  { value: 'acm', label: 'ACM', description: 'Sends the selected ACM certificate ARN.' },
  { value: 'iam', label: 'IAM', description: 'Sends the selected IAM server certificate ID.' },
];
const SUPPORT_METHODS = settings(['sni-only', 'vip', 'static-ip'] as const, 'as the SSL support method');
const MINIMUM_PROTOCOLS = settings(
  [
    'SSLv3',
    'TLSv1',
    'TLSv1_2016',
    'TLSv1.1_2016',
    'TLSv1.2_2018',
    'TLSv1.2_2019',
    'TLSv1.2_2021',
    'TLSv1.3_2025',
    'TLSv1.2_2025',
  ] as const,
  'as the minimum protocol version',
);
const MTLS_MODES = settings(['required', 'optional', 'passthrough'] as const, 'as the viewer mTLS mode');

type ConnectedSectionProps = SettingsSectionProps & { connection: AreaConnection };

export function ViewerCertificateEditor({ draft, connection, errors, onChange }: ConnectedSectionProps) {
  const viewer = draft.fields.ViewerCertificate;
  const source = draft.certificateSource;
  const custom = source === 'acm' || source === 'iam';
  const acm = source === 'acm';
  return (
    <Container header={<Header variant="h2">Viewer certificate</Header>}>
      <SpaceBetween size="m">
        <FixedField
          label="Certificate source"
          options={CERTIFICATE_SOURCES}
          value={source}
          optional
          onChange={(value) => onChange(chooseCertificateSource(draft, value))}
        />
        {custom ? (
          <>
            <HeldBehaviorField
              key={source}
              label={acm ? 'ACM certificate' : 'IAM certificate'}
              connection={connection}
              source={
                acm ? certificateChoices(connection.engineOrigin) : serverCertificateChoices(connection.engineOrigin)
              }
              value={acm ? viewer?.ACMCertificateArn : viewer?.IAMCertificateId}
              error={errors.Certificate}
              onChange={(id) => onChange(chooseCertificate(draft, id))}
            />
            <ColumnLayout columns={2}>
              <FixedField
                label="SSL support method"
                options={SUPPORT_METHODS}
                value={viewer?.SSLSupportMethod}
                optional
                onChange={(value) =>
                  onChange(
                    withSettingsField(draft, 'ViewerCertificate', withField({ ...viewer }, 'SSLSupportMethod', value)),
                  )
                }
              />
              <FixedField
                label="Minimum protocol version"
                options={MINIMUM_PROTOCOLS}
                value={viewer?.MinimumProtocolVersion}
                optional
                onChange={(value) =>
                  onChange(
                    withSettingsField(
                      draft,
                      'ViewerCertificate',
                      withField({ ...viewer }, 'MinimumProtocolVersion', value),
                    ),
                  )
                }
              />
            </ColumnLayout>
            <ListRows
              label="Aliases"
              item="alias"
              rows={draft.aliases}
              empty={() => ''}
              limit={MAX_ALIASES}
              error={errors.Aliases}
              onChange={(aliases) => onChange({ ...draft, aliases })}
              render={({ value }, index, change) => (
                <TextField label={`Alias ${index + 1}`} value={value} onChange={change} />
              )}
            />
          </>
        ) : (
          draft.aliases.length > 0 && (
            <FormField label="Aliases" errorText={errors.Aliases}>
              <Button formAction="none" onClick={() => onChange({ ...draft, aliases: [] })}>
                Clear aliases
              </Button>
            </FormField>
          )
        )}
      </SpaceBetween>
    </Container>
  );
}

function ViewerMtlsEditor({ draft, connection, errors, onChange }: ConnectedSectionProps) {
  const mtls = draft.fields.ViewerMtlsConfig;
  const trust = mtls?.TrustStoreConfig;
  const updateTrust = (next: typeof trust) =>
    onChange(withSettingsField(draft, 'ViewerMtlsConfig', withField({ ...mtls }, 'TrustStoreConfig', next)));

  return (
    <OptionSection
      label="viewer mTLS"
      enabled={mtls !== undefined}
      onChange={(set) => onChange(withSettingsField(draft, 'ViewerMtlsConfig', set ? {} : undefined))}
    >
      <FixedField
        label="Viewer mTLS mode"
        options={MTLS_MODES}
        value={mtls?.Mode}
        optional
        onChange={(value) =>
          onChange(withSettingsField(draft, 'ViewerMtlsConfig', withField({ ...mtls }, 'Mode', value)))
        }
      />
      <OptionSection
        label="trust store"
        enabled={trust !== undefined}
        onChange={(set) => updateTrust(set ? { TrustStoreId: undefined } : undefined)}
      >
        {trust !== undefined && (
          <SpaceBetween size="m">
            <HeldBehaviorField
              label="Trust store"
              connection={connection}
              source={trustStoreChoices(connection.engineOrigin)}
              value={trust.TrustStoreId}
              error={errors.TrustStoreId}
              onChange={(TrustStoreId) => updateTrust({ ...trust, TrustStoreId })}
            />
            <ColumnLayout columns={2}>
              <BooleanField
                label="Advertise trust store CA names"
                setting="for advertising trust store CA names"
                value={trust.AdvertiseTrustStoreCaNames}
                error={undefined}
                onChange={(value) => updateTrust(withField(trust, 'AdvertiseTrustStoreCaNames', value))}
              />
              <BooleanField
                label="Ignore certificate expiry"
                setting="for ignoring certificate expiry"
                value={trust.IgnoreCertificateExpiry}
                error={undefined}
                onChange={(value) => updateTrust(withField(trust, 'IgnoreCertificateExpiry', value))}
              />
            </ColumnLayout>
          </SpaceBetween>
        )}
      </OptionSection>
    </OptionSection>
  );
}

export function SecurityAssociationsEditor(props: ConnectedSectionProps) {
  const { draft, connection, onChange } = props;
  const { fields, starting } = draft;
  return (
    <Container header={<Header variant="h2">Security associations</Header>}>
      <SpaceBetween size="m">
        <ColumnLayout columns={2}>
          <HeldBehaviorField
            label="Continuous deployment policy"
            connection={connection}
            source={deploymentChoices(connection.engineOrigin)}
            value={fields.ContinuousDeploymentPolicyId || undefined}
            error={undefined}
            optional
            onChange={(id) => {
              const policyId = preserveStartingEmpty(id, starting?.ContinuousDeploymentPolicyId);
              onChange(withSettingsField(draft, 'ContinuousDeploymentPolicyId', policyId));
            }}
          />
          <HeldBehaviorField
            label="Connection function"
            connection={connection}
            source={connectionFunctionChoices(connection.engineOrigin)}
            value={fields.ConnectionFunctionAssociation?.Id}
            error={undefined}
            optional
            onChange={(Id) =>
              onChange(
                withSettingsField(
                  draft,
                  'ConnectionFunctionAssociation',
                  Id === undefined ? undefined : { ...fields.ConnectionFunctionAssociation, Id },
                ),
              )
            }
          />
        </ColumnLayout>
        <ViewerMtlsEditor {...props} />
      </SpaceBetween>
    </Container>
  );
}
