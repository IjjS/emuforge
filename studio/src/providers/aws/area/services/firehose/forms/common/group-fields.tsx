import SpaceBetween from '@cloudscape-design/components/space-between';

import { deliveryLogGroupChoices, deliveryLogStreamChoices, secretChoices } from '../../choices/common/sources';
import { partOf, type GroupProps } from './contract';
import { BooleanField, NumberField } from './controls';
import { follow } from './dependent';
import { useFields } from './fields-context';
import {
  BUFFERING_LIMITS,
  logScope,
  RETRY_LIMITS,
  type BufferingDraft,
  type BufferingLimits,
  type LoggingDraft,
  type RetryDraft,
  type SecretsDraft,
} from './groups';
import { DependentField, HeldField, RoleField } from './held-field';

export function BufferingFields({
  path,
  draft,
  onChange,
  limits = BUFFERING_LIMITS.s3,
}: GroupProps<BufferingDraft> & { limits?: BufferingLimits }) {
  return (
    <SpaceBetween size="m">
      <NumberField
        path={`${path}.SizeInMBs`}
        label={limits.size.required === true ? 'Buffer size in MB' : 'Buffer size in MB - optional'}
        limits={limits.size}
        value={draft.SizeInMBs}
        onChange={(SizeInMBs) => onChange((latest) => ({ ...latest, SizeInMBs }))}
      />
      <NumberField
        path={`${path}.IntervalInSeconds`}
        label="Buffer interval in seconds - optional"
        limits={limits.interval}
        value={draft.IntervalInSeconds}
        onChange={(IntervalInSeconds) => onChange((latest) => ({ ...latest, IntervalInSeconds }))}
      />
    </SpaceBetween>
  );
}

export function RetryFields({ path, draft, onChange }: GroupProps<RetryDraft>) {
  return (
    <NumberField
      path={`${path}.DurationInSeconds`}
      label="Retry duration in seconds - optional"
      limits={RETRY_LIMITS}
      value={draft.DurationInSeconds}
      onChange={(DurationInSeconds) => onChange((latest) => ({ ...latest, DurationInSeconds }))}
    />
  );
}

export function LoggingFields({ path, start, draft, onChange }: GroupProps<LoggingDraft>) {
  const { connection } = useFields();
  const group = draft.LogGroupName === '' ? undefined : draft.LogGroupName;
  return (
    <SpaceBetween size="m">
      <BooleanField
        path={`${path}.Enabled`}
        label="CloudWatch error logging - optional"
        on="Sends logging as on, with the log group and stream chosen here."
        off="Sends logging as off, with the log group and stream chosen here."
        start={start.Enabled}
        value={draft.Enabled}
        onChange={(Enabled) => onChange((latest) => ({ ...latest, Enabled }))}
      />
      <HeldField
        path={`${path}.LogGroupName`}
        label="Log group - optional"
        things="log groups"
        source={deliveryLogGroupChoices(connection.engineOrigin)}
        start={start.LogGroupName}
        value={draft.LogGroupName}
        optional
        onChange={(LogGroupName) =>
          onChange((latest) => ({
            ...latest,
            LogGroupName,
            LogStreamName: follow(latest.LogStreamName, logScope(LogGroupName), start.LogStreamName),
          }))
        }
      />
      <DependentField
        path={`${path}.LogStreamName`}
        label="Log stream - optional"
        things="log streams"
        noun="a log stream"
        source={deliveryLogStreamChoices(connection.engineOrigin, group)}
        parent={{ noun: 'a log group', value: group }}
        start={start.LogStreamName}
        value={draft.LogStreamName}
        optional
        onChange={partOf(onChange, 'LogStreamName')}
      />
    </SpaceBetween>
  );
}

export function SecretsFields({
  path,
  start,
  draft,
  onChange,
  required = false,
}: GroupProps<SecretsDraft> & { required?: boolean }) {
  const { connection } = useFields();
  return (
    <SpaceBetween size="m">
      <BooleanField
        path={`${path}.Enabled`}
        label="Secrets Manager"
        on="Sends the secret and role chosen here as in use."
        off="Sends the secret and role chosen here as not in use."
        required={required}
        start={start.Enabled}
        value={draft.Enabled}
        onChange={(Enabled) => onChange((latest) => ({ ...latest, Enabled }))}
      />
      <HeldField
        path={`${path}.SecretARN`}
        label="Secret"
        things="secrets"
        constraint="Needed while Secrets Manager is on. Studio does not read what the secret holds."
        source={secretChoices(connection.engineOrigin)}
        start={start.SecretARN}
        value={draft.SecretARN}
        optional
        onChange={(SecretARN) => onChange((latest) => ({ ...latest, SecretARN }))}
      />
      <RoleField
        path={`${path}.RoleARN`}
        label="Secret access role - optional"
        start={start.RoleARN}
        value={draft.RoleARN}
        optional
        onChange={(RoleARN) => onChange((latest) => ({ ...latest, RoleARN }))}
      />
    </SpaceBetween>
  );
}
