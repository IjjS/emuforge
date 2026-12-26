import type { AuthenticationMode, LogType } from '@aws-sdk/client-eks';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { literalOption } from '../choices/fixed';
import type { SectionProps } from '../contracts';
import { AUTHENTICATION_MODES, nextAuthenticationModes } from '../requests/readings';
import { LOG_TYPES, offersCreatorAdmin, type SettingsDraft, type SettingsField } from './draft';
import { RemoteNetworks } from './remote-networks';
import { SettingSelect, SwitchSelect } from './setting-select';
import { optionalLabel, unsetOption } from './unset-option';
import { VersionFields } from './version-fields';

type SettingsSectionProps = SectionProps<SettingsDraft, SettingsField>;

/** Every setting of this section: the version with what depends on it, then the optional ones. */
export function SettingsSection(props: SettingsSectionProps) {
  return (
    <SpaceBetween size="l">
      <VersionFields {...props} />
      <OptionalSettings {...props} />
    </SpaceBetween>
  );
}

/** Access, logging, zonal shift, deletion protection and remote networks. None of them depends on the version. */
export function OptionalSettings(props: SettingsSectionProps) {
  const { subject, draft, onChange, errors, disabled } = props;
  const cluster = subject.mode === 'edit' ? subject.cluster : undefined;
  const change = (changes: Partial<SettingsDraft>) => onChange((current) => ({ ...current, ...changes }));

  return (
    <SpaceBetween size="l">
      <AccessFields {...props} />
      <LoggingFields {...props} />
      <Container header={<Header variant="h2">Resilience and protection</Header>}>
        <SpaceBetween size="l">
          <SwitchSelect
            label={optionalLabel(subject, 'Zonal shift')}
            setting="zonal shift"
            value={draft.zonalShift}
            unset={unsetOption(subject, cluster?.zonalShiftConfig?.enabled)}
            disabled={disabled}
            onChange={(zonalShift) => change({ zonalShift })}
          />
          <SwitchSelect
            label={optionalLabel(subject, 'Deletion protection')}
            setting="deletion protection"
            constraint="Turn off deletion protection before deleting this cluster."
            value={draft.deletionProtection}
            unset={unsetOption(subject, cluster?.deletionProtection)}
            disabled={disabled}
            onChange={(deletionProtection) => change({ deletionProtection })}
          />
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header variant="h2" description="CIDR blocks of nodes and pods that run outside the VPC.">
            Remote networks
          </Header>
        }
      >
        <SpaceBetween size="l">
          <RemoteNetworks
            kind="node"
            heading={optionalLabel(subject, 'Remote node networks')}
            networks={draft.nodeNetworks}
            errors={errors}
            disabled={disabled}
            onChange={(update) => onChange((now) => ({ ...now, nodeNetworks: update(now.nodeNetworks) }))}
          />
          <RemoteNetworks
            kind="pod"
            heading={optionalLabel(subject, 'Remote pod networks')}
            networks={draft.podNetworks}
            errors={errors}
            disabled={disabled}
            onChange={(update) => onChange((now) => ({ ...now, podNetworks: update(now.podNetworks) }))}
          />
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

function AccessFields({ subject, draft, onChange, disabled }: SettingsSectionProps) {
  const creating = subject.mode === 'create';
  const current = creating ? undefined : subject.cluster.accessConfig?.authenticationMode;
  const next = nextAuthenticationModes(current);
  const modes = creating ? AUTHENTICATION_MODES : current === undefined ? [] : [current, ...next];
  return (
    <Container header={<Header variant="h2">Access</Header>}>
      <SpaceBetween size="l">
        <SettingSelect<AuthenticationMode>
          label={optionalLabel(subject, 'Authentication mode')}
          options={modes.map((mode) => literalOption(mode, 'authentication mode'))}
          value={draft.authenticationMode}
          unset={unsetOption(subject, current)}
          constraint={next.length > 0 ? 'You cannot return to the earlier authentication mode.' : undefined}
          disabled={disabled}
          onChange={(authenticationMode) => onChange((now) => ({ ...now, authenticationMode }))}
        />
        {creating && offersCreatorAdmin(draft.authenticationMode) && (
          <SwitchSelect
            label={optionalLabel(subject, 'Creator administrator access')}
            setting="creator administrator access"
            constraint="On adds an access entry for the creator."
            value={draft.creatorAdmin}
            unset={unsetOption(subject, undefined)}
            disabled={disabled}
            onChange={(creatorAdmin) => onChange((now) => ({ ...now, creatorAdmin }))}
          />
        )}
      </SpaceBetween>
    </Container>
  );
}

const CHOOSE_TYPES = 'choose';

function LoggingFields({ subject, draft, onChange, disabled }: SettingsSectionProps) {
  const { logTypes } = draft;
  const unset = unsetOption(subject, subject.mode === 'edit' ? subject.cluster.logging?.clusterLogging : undefined);

  const toggle = (type: LogType, checked: boolean) =>
    onChange((now) => {
      const others = (now.logTypes ?? []).filter((each) => each !== type);
      return { ...now, logTypes: checked ? [...others, type] : others };
    });

  return (
    <Container header={<Header variant="h2">Control plane logs</Header>}>
      <SpaceBetween size="l">
        {unset && (
          <FormField label={optionalLabel(subject, 'Logging')}>
            <RadioGroup
              value={logTypes === undefined ? unset.value : CHOOSE_TYPES}
              items={[
                { ...unset, disabled },
                {
                  value: CHOOSE_TYPES,
                  label: 'Choose log types',
                  description: 'Sends the complete set of enabled log types.',
                  disabled,
                },
              ]}
              onChange={({ detail }) =>
                onChange((now) => ({ ...now, logTypes: detail.value === CHOOSE_TYPES ? [] : undefined }))
              }
            />
          </FormField>
        )}
        {logTypes && (
          <FormField
            label="Enabled log types"
            constraintText={
              logTypes.length === 0
                ? 'No log type is selected, so all of them are off.'
                : 'Only the selected log types stay on.'
            }
          >
            <SpaceBetween size="xs">
              {LOG_TYPES.map((type) => (
                <Checkbox
                  key={type}
                  checked={logTypes.includes(type)}
                  disabled={disabled}
                  description={literalOption(type, 'enabled log types').description}
                  onChange={({ detail }) => toggle(type, detail.checked)}
                >
                  {type}
                </Checkbox>
              ))}
            </SpaceBetween>
          </FormField>
        )}
      </SpaceBetween>
    </Container>
  );
}
