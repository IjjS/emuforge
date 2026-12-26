import type { SupportType } from '@aws-sdk/client-eks';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useEffectEvent } from 'react';

import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import { ValueText } from '../../../components/value-text';
import { EMULATOR_DEFAULT, literalOption, tierOptions } from '../choices/fixed';
import { versionChoices } from '../choices/sources';
import type { SectionProps } from '../contracts';
import { useClusterVersion } from '../queries';
import { EksReadFailure } from '../requests/read-failure';
import { allowedSupportTypes, provisionedTiers, type ClusterVersion } from '../requests/versions';
import {
  currentDetails,
  effectiveVersion,
  versionLabel,
  withVersionDetails,
  type SettingsDraft,
  type SettingsField,
} from './draft';
import { SettingSelect, type OptionStatus } from './setting-select';
import { optionalLabel, unsetOption } from './unset-option';

/** The version with the settings whose choices depend on it. Reads the details of the version in effect. */
export function VersionFields({
  connection,
  subject,
  draft,
  onChange,
  errors,
  disabled,
}: SectionProps<SettingsDraft, SettingsField>) {
  const version = effectiveVersion(subject, draft);
  const lookup = useClusterVersion(
    connection.engineOrigin,
    version === undefined ? undefined : version === '' ? { kind: 'default' } : { kind: 'selected', version },
  );
  const takeDetails = useEffectEvent((read: readonly ClusterVersion[]) => {
    if (version !== undefined) onChange((current) => withVersionDetails(subject, current, version, read[0]));
  });
  useEffect(() => {
    if (lookup.value !== undefined) takeDetails(lookup.value);
  }, [lookup.value]);

  const creating = subject.mode === 'create';
  const details = currentDetails(subject, draft);
  const info = details?.info;
  const label = versionLabel(subject, draft);
  const failure = details === undefined ? lookup.failure : undefined;
  const loading = version !== undefined && details === undefined && failure === undefined;
  const status: Pick<OptionStatus, 'state' | 'onRetry'> = {
    state: loading ? 'loading' : failure ? 'failed' : 'finished',
    onRetry: failure?.kind === 'not-implemented' ? undefined : lookup.refresh,
  };

  // Creation takes standard support only on a version known to have it.
  const supportTypes = creating && details === undefined ? ['EXTENDED'] : allowedSupportTypes(subject.mode, info);
  const onlyExtended = creating && details !== undefined && !supportTypes.includes('STANDARD');
  const startingSupport = creating ? undefined : subject.cluster.upgradePolicy?.supportType;

  const startingTier = creating ? undefined : subject.cluster.controlPlaneScalingConfig?.tier;
  const tiers = tierOptions(info);
  if (startingTier !== undefined && !tiers.some(({ value }) => value === startingTier)) {
    tiers.push({ value: startingTier, label: startingTier, ...(details && { description: NOT_IN_LIST }) });
  }

  return (
    <Container header={<Header variant="h2">Version and scaling</Header>}>
      <SpaceBetween size="l">
        {creating ? (
          <FormField
            label={optionalLabel(subject, 'Kubernetes version')}
            constraintText={version === '' && info ? `The emulator's default is ${label}.` : undefined}
          >
            <ChoiceSelect
              ariaLabel="Kubernetes version"
              connection={connection}
              source={versionChoices(connection.engineOrigin)}
              things="Kubernetes versions"
              fixed={EMULATOR_DEFAULT.label}
              fixedDescription={EMULATOR_DEFAULT.description}
              triggerVariant="option"
              held={disabled ? 'Saving the cluster' : undefined}
              value={draft.version}
              onChange={(chosen) => onChange((current) => ({ ...current, version: chosen }))}
            />
          </FormField>
        ) : (
          <div>
            <Box variant="awsui-key-label">Kubernetes version</Box>
            <ValueText kind="fixed" value={version} none="–" />
            <Box color="text-body-secondary" fontSize="body-s">
              To move to another version, use Change version in the Updates and insights tab of the cluster page.
            </Box>
          </div>
        )}
        {loading && <StatusIndicator type="loading">Loading version details</StatusIndicator>}
        {failure && (
          <EksReadFailure
            failure={failure}
            connection={connection}
            resource="version details"
            onRetry={lookup.refresh}
          />
        )}
        {details && !info && (
          <StatusIndicator type="info">The emulator returned no details for {label}.</StatusIndicator>
        )}
        <SettingSelect<SupportType>
          label={optionalLabel(subject, 'Support type')}
          options={supportTypes.map((type) => literalOption(type, 'support type'))}
          value={draft.supportType.value}
          unset={unsetOption(subject, startingSupport)}
          placeholder={draft.supportType.lost && 'Choose a support type'}
          constraint={
            onlyExtended ? `${label} is in extended support, so a new cluster cannot use STANDARD.` : undefined
          }
          error={
            errors.supportType ?? lostMessage(draft.supportType.lost, details, `Choose a support type for ${label}.`)
          }
          status={creating ? { ...status, things: 'support types' } : undefined}
          disabled={disabled}
          onChange={(value) => onChange((current) => ({ ...current, supportType: { value } }))}
        />
        <SettingSelect
          label={optionalLabel(subject, 'Control plane scaling tier')}
          options={tiers}
          value={draft.tier.value}
          unset={unsetOption(subject, startingTier)}
          placeholder={draft.tier.lost && 'Choose a scaling tier'}
          error={errors.tier ?? lostMessage(draft.tier.lost, details, `Choose a scaling tier for ${label}.`)}
          status={{
            ...status,
            things: 'scaling tiers',
            end:
              details && provisionedTiers(info).length === 0
                ? `The emulator lists no provisioned tiers for ${label}.`
                : undefined,
          }}
          disabled={disabled}
          onChange={(value) => onChange((current) => ({ ...current, tier: { value } }))}
        />
      </SpaceBetween>
    </Container>
  );
}

/** Shown before the first submission too, since the form itself took the choice away. */
function lostMessage(lost: object | undefined, details: object | undefined, message: string): string | undefined {
  return lost && details ? message : undefined;
}
