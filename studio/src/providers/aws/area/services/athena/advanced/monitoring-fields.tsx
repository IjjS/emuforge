import type { MonitoringConfiguration } from '@aws-sdk/client-athena';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { optional } from '../../../components/choice-select';
import { HeldField } from '../results/held-field';
import { KeyField, LocationFields } from '../results/resource-fields';
import { NOT_SET } from '../results/settings';
import { useAthenaPage } from '../shared/visit';
import { logGroupChoices } from './choices';
import { Collection, RowGroups, TextRows } from './collection-fields';
import { ReplacedWhole, SwitchField } from './controls';
import { STREAM_PREFIX_RULE, type LogTypeRow, type MonitoringDraft, type MonitoringErrors } from './monitoring';
import { isLogGroup } from './requests';

interface DestinationProps {
  title: string;
  /** The label of its switch, which every request with the destination carries. */
  label: string;
  enabled: boolean | undefined;
  onEnable: (enabled: boolean | undefined) => void;
  children: ReactNode;
}

/** One place for logs. Its settings are drawn, and sent, once its switch is on Yes or No. */
function Destination({ title, label, enabled, onEnable, children }: DestinationProps) {
  return (
    <SpaceBetween size="s">
      <Box variant="h3">{title}</Box>
      <SpaceBetween size="l">
        <SwitchField label={label} setting={title} value={enabled} unset={NOT_SET} onChange={onEnable} />
        {enabled !== undefined && children}
      </SpaceBetween>
    </SpaceBetween>
  );
}

interface MonitoringFieldsProps {
  /** The group's settings as read, on an edit. */
  saved?: MonitoringConfiguration | undefined;
  draft: MonitoringDraft;
  onChange: (draft: MonitoringDraft) => void;
  /** What to show beside the fields, from `monitoringErrors`. */
  errors?: MonitoringErrors;
}

function CloudWatchFields({ saved, draft, onChange, errors = {} }: MonitoringFieldsProps) {
  const { visit } = useAthenaPage();
  const { enabled, group, prefix, types } = draft.cloudWatch;
  const change = (part: Partial<MonitoringDraft['cloudWatch']>) =>
    onChange({ ...draft, cloudWatch: { ...draft.cloudWatch, ...part } });
  return (
    <Destination
      title="CloudWatch logs"
      label="Send to CloudWatch Logs"
      enabled={enabled}
      onEnable={(next) => change({ enabled: next })}
    >
      <HeldField
        label="Log group"
        things="log groups"
        source={logGroupChoices(visit.endpoint)}
        saved={saved?.CloudWatchLoggingConfiguration?.LogGroup}
        value={group}
        matches={isLogGroup}
        unset={NOT_SET}
        onChange={(next) => change({ group: next })}
      />
      <FormField
        label="Log stream prefix"
        constraintText={STREAM_PREFIX_RULE}
        {...optional({ errorText: errors.prefix })}
      >
        <Input
          value={prefix}
          autoComplete={false}
          spellcheck={false}
          onChange={({ detail }) => change({ prefix: detail.value })}
        />
      </FormField>
      <Collection title="Log types" kind="map" value={types} onChange={(next) => change({ types: next })}>
        {(rows, onRows) => (
          <RowGroups rows={rows} onChange={onRows} noun="log type" blank={(): LogTypeRow => ({ key: '', values: [] })}>
            {(row, onRow, index) => (
              <SpaceBetween size="l">
                <FormField label="Name" {...optional({ errorText: errors.types?.[index] })}>
                  <Input
                    value={row.key}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => onRow({ ...row, key: detail.value })}
                  />
                </FormField>
                <TextRows rows={row.values} onChange={(values) => onRow({ ...row, values })} />
              </SpaceBetween>
            )}
          </RowGroups>
        )}
      </Collection>
    </Destination>
  );
}

/** The three destinations of a group's logs, which are saved together. */
export function MonitoringFields(props: MonitoringFieldsProps) {
  const { saved, draft, onChange } = props;
  const { managed, s3 } = draft;
  const changeManaged = (part: Partial<typeof managed>) => onChange({ ...draft, managed: { ...managed, ...part } });
  const changeS3 = (part: Partial<typeof s3>) => onChange({ ...draft, s3: { ...s3, ...part } });
  return (
    <SpaceBetween size="l">
      <ReplacedWhole saved={saved} settings="monitoring settings" />
      <CloudWatchFields {...props} />
      <Destination
        title="Managed logs"
        label="Keep managed logs"
        enabled={managed.enabled}
        onEnable={(enabled) => changeManaged({ enabled })}
      >
        <KeyField
          label="Managed logs key"
          saved={saved?.ManagedLoggingConfiguration?.KmsKey}
          value={managed.key}
          unset={NOT_SET}
          onChange={(key) => changeManaged({ key })}
        />
      </Destination>
      <Destination
        title="S3 logs"
        label="Send to S3"
        enabled={s3.enabled}
        onEnable={(enabled) => changeS3({ enabled })}
      >
        <LocationFields
          noun="S3 logs"
          saved={saved?.S3LoggingConfiguration?.LogLocation}
          value={s3.location}
          unset={NOT_SET}
          onChange={(location) => changeS3({ location })}
        />
        <KeyField
          label="S3 logs key"
          saved={saved?.S3LoggingConfiguration?.KmsKey}
          value={s3.key}
          unset={NOT_SET}
          onChange={(key) => changeS3({ key })}
        />
      </Destination>
    </SpaceBetween>
  );
}
