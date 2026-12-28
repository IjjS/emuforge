import { DeliveryStreamType } from '@aws-sdk/client-firehose';
import DateInput from '@cloudscape-design/components/date-input';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import TimeInput from '@cloudscape-design/components/time-input';

import { optional } from '../../../../components/choice-select';
import { mskClusterChoices, topicChoices } from '../../choices/catalog/clusters';
import { endpointServiceChoices, sourceStreamChoices } from '../../choices/common/sources';
import { partOf, type GroupProps } from '../common/contract';
import { FixedField, NumberField, TextField } from '../common/controls';
import { follow } from '../common/dependent';
import { useFields } from '../common/fields-context';
import { OptionalSection } from '../common/form-fields';
import { SecretsFields } from '../common/group-fields';
import { DependentField, HeldField, RoleField } from '../common/held-field';
import {
  clusterName,
  clusterScope,
  CONNECTIVITIES,
  DATABASE_TYPES,
  ENDPOINT_GUIDANCE,
  PATTERN_LIMITS,
  PORT_GUIDANCE,
  SOURCE_TYPES,
  SSL_MODES,
  THROUGHPUT_LIMITS,
  WATERMARK_GUIDANCE,
  type DatabaseDraft,
  type DirectPutDraft,
  type KinesisDraft,
  type MskDraft,
  type PatternsDraft,
  type SourceDraft,
  type UtcTimeDraft,
} from './sources';
import type { TextLimits } from './text-list';
import { TextListFields } from './text-list-fields';

export function DirectPutFields({ path, draft, onChange }: GroupProps<DirectPutDraft>) {
  return (
    <NumberField
      path={`${path}.ThroughputHintInMBs`}
      label="Throughput hint in MB per second - optional"
      limits={THROUGHPUT_LIMITS}
      value={draft.ThroughputHintInMBs}
      onChange={(ThroughputHintInMBs) => onChange((latest) => ({ ...latest, ThroughputHintInMBs }))}
    />
  );
}

export function KinesisFields({ path, start, draft, onChange }: GroupProps<KinesisDraft>) {
  const { connection } = useFields();
  return (
    <SpaceBetween size="m">
      <HeldField
        path={`${path}.KinesisStreamARN`}
        label="Kinesis data stream"
        things="Kinesis data streams"
        source={sourceStreamChoices(connection.engineOrigin)}
        start={start.KinesisStreamARN}
        value={draft.KinesisStreamARN}
        onChange={(KinesisStreamARN) => onChange((latest) => ({ ...latest, KinesisStreamARN }))}
      />
      <RoleField
        path={`${path}.RoleARN`}
        label="Source access role"
        start={start.RoleARN}
        value={draft.RoleARN}
        onChange={(RoleARN) => onChange((latest) => ({ ...latest, RoleARN }))}
      />
    </SpaceBetween>
  );
}

function StartTimeFields({ path, draft, onChange }: Omit<GroupProps<UtcTimeDraft>, 'start'>) {
  const { errors, pending, bind } = useFields();
  const error = errors[path];
  const state = { readOnly: pending, invalid: error !== undefined };
  return (
    <div role="group" aria-label="Start reading from">
      <SpaceBetween size="m">
        <FormField
          label="Start date in UTC - optional"
          constraintText="YYYY-MM-DD. Enter both the date and the time, or neither."
          {...optional({ errorText: error })}
        >
          <DateInput
            {...state}
            ref={bind(path)}
            format="iso"
            value={draft.date}
            onChange={({ detail }) => onChange((latest) => ({ ...latest, date: detail.value }))}
          />
        </FormField>
        <FormField label="Start time in UTC - optional" constraintText="HH:MM:SS, 24-hour.">
          <TimeInput
            {...state}
            format="hh:mm:ss"
            use24Hour
            value={draft.time}
            onChange={({ detail }) => onChange((latest) => ({ ...latest, time: detail.value }))}
          />
        </FormField>
      </SpaceBetween>
    </div>
  );
}

export function MskFields({ path, start, draft, onChange }: GroupProps<MskDraft>) {
  const { connection } = useFields();
  const authentication = `${path}.AuthenticationConfiguration`;
  const handleAuthentication = partOf(onChange, 'AuthenticationConfiguration');
  return (
    <SpaceBetween size="m">
      <HeldField
        path={`${path}.MSKClusterARN`}
        label="MSK cluster"
        things="MSK clusters"
        source={mskClusterChoices(connection.engineOrigin)}
        start={start.MSKClusterARN}
        value={draft.MSKClusterARN}
        onChange={(MSKClusterARN) =>
          onChange((latest) => ({
            ...latest,
            MSKClusterARN,
            TopicName: follow(latest.TopicName, clusterScope(MSKClusterARN), start.TopicName),
          }))
        }
      />
      <DependentField
        path={`${path}.TopicName`}
        label="Topic"
        things="topics"
        noun="a topic"
        source={topicChoices(connection.engineOrigin, draft.MSKClusterARN)}
        parent={{ noun: 'an MSK cluster', value: clusterName(draft.MSKClusterARN) }}
        start={start.TopicName}
        value={draft.TopicName}
        onChange={partOf(onChange, 'TopicName')}
      />
      <RoleField
        path={`${authentication}.RoleARN`}
        label="Source access role"
        start={start.AuthenticationConfiguration.RoleARN}
        value={draft.AuthenticationConfiguration.RoleARN}
        onChange={(RoleARN) => handleAuthentication((latest) => ({ ...latest, RoleARN }))}
      />
      <FixedField
        path={`${authentication}.Connectivity`}
        label="Connectivity"
        options={CONNECTIVITIES}
        start={start.AuthenticationConfiguration.Connectivity}
        value={draft.AuthenticationConfiguration.Connectivity}
        required
        onChange={(Connectivity) => handleAuthentication((latest) => ({ ...latest, Connectivity }))}
      />
      <StartTimeFields
        path={`${path}.ReadFromTimestamp`}
        draft={draft.ReadFromTimestamp}
        onChange={partOf(onChange, 'ReadFromTimestamp')}
      />
    </SpaceBetween>
  );
}

function PatternsFields({
  path,
  thing,
  limits,
  draft,
  onChange,
}: Omit<GroupProps<PatternsDraft>, 'start'> & { thing: string; limits: TextLimits }) {
  const things = `${thing.charAt(0).toUpperCase()}${thing.slice(1)}s`;
  return (
    <>
      <TextListFields
        path={`${path}.Include`}
        title={`${things} to include`}
        noun={`${thing} to include`}
        limits={limits}
        draft={draft.Include}
        onChange={partOf(onChange, 'Include')}
      />
      <TextListFields
        path={`${path}.Exclude`}
        title={`${things} to exclude`}
        noun={`${thing} to exclude`}
        limits={limits}
        draft={draft.Exclude}
        onChange={partOf(onChange, 'Exclude')}
      />
    </>
  );
}

export function DatabaseFields({ path, start, draft, onChange }: GroupProps<DatabaseDraft>) {
  const { connection } = useFields();
  const filters = ['Databases', 'Tables', 'Columns', 'SurrogateKeys'];
  return (
    <SpaceBetween size="m">
      <FixedField
        path={`${path}.Type`}
        label="Database type"
        options={DATABASE_TYPES}
        start={start.Type}
        value={draft.Type}
        required
        onChange={(Type) => onChange((latest) => ({ ...latest, Type }))}
      />
      <TextField
        path={`${path}.Endpoint`}
        label="Database endpoint"
        constraint={ENDPOINT_GUIDANCE}
        value={draft.Endpoint}
        onChange={(Endpoint) => onChange((latest) => ({ ...latest, Endpoint }))}
      />
      <TextField
        path={`${path}.Port`}
        label="Port"
        numeric
        constraint={PORT_GUIDANCE}
        value={draft.Port}
        onChange={(Port) => onChange((latest) => ({ ...latest, Port }))}
      />
      <FixedField
        path={`${path}.SSLMode`}
        label="SSL mode - optional"
        options={SSL_MODES}
        start={start.SSLMode}
        value={draft.SSLMode}
        onChange={(SSLMode) => onChange((latest) => ({ ...latest, SSLMode }))}
      />
      <HeldField
        path={`${path}.VpcEndpointServiceName`}
        label="VPC endpoint service"
        things="endpoint services"
        source={endpointServiceChoices(connection.engineOrigin)}
        start={start.VpcEndpointServiceName}
        value={draft.VpcEndpointServiceName}
        onChange={(VpcEndpointServiceName) => onChange((latest) => ({ ...latest, VpcEndpointServiceName }))}
      />
      <SecretsFields
        path={`${path}.SecretsManagerConfiguration`}
        start={start.SecretsManagerConfiguration}
        draft={draft.SecretsManagerConfiguration}
        onChange={partOf(onChange, 'SecretsManagerConfiguration')}
        required
      />
      <TextField
        path={`${path}.SnapshotWatermarkTable`}
        label="Snapshot watermark table"
        description="The full name of the table in the source database that tracks the progress of a snapshot."
        constraint={WATERMARK_GUIDANCE}
        value={draft.SnapshotWatermarkTable}
        onChange={(SnapshotWatermarkTable) => onChange((latest) => ({ ...latest, SnapshotWatermarkTable }))}
      />
      <OptionalSection
        header="Filters and surrogate keys - optional"
        paths={filters.map((member) => `${path}.${member}`)}
      >
        <SpaceBetween size="l">
          <PatternsFields
            path={`${path}.Databases`}
            thing="database"
            limits={PATTERN_LIMITS.Databases}
            draft={draft.Databases}
            onChange={partOf(onChange, 'Databases')}
          />
          <PatternsFields
            path={`${path}.Tables`}
            thing="table"
            limits={PATTERN_LIMITS.Tables}
            draft={draft.Tables}
            onChange={partOf(onChange, 'Tables')}
          />
          <PatternsFields
            path={`${path}.Columns`}
            thing="column"
            limits={PATTERN_LIMITS.Columns}
            draft={draft.Columns}
            onChange={partOf(onChange, 'Columns')}
          />
          <TextListFields
            path={`${path}.SurrogateKeys`}
            title="Surrogate keys"
            noun="surrogate key"
            limits={PATTERN_LIMITS.SurrogateKeys}
            draft={draft.SurrogateKeys}
            onChange={partOf(onChange, 'SurrogateKeys')}
          />
        </SpaceBetween>
      </OptionalSection>
    </SpaceBetween>
  );
}

/** The source's type and the settings of that type. `path` may be blank for a form that holds the source at its top. */
export function SourceFields({ path, start, draft, onChange }: GroupProps<SourceDraft>) {
  const member = (name: keyof SourceDraft) => (path === '' ? name : `${path}.${name}`);
  const group = <Key extends keyof SourceDraft>(name: Key) => ({
    path: member(name),
    start: start[name],
    draft: draft[name],
    onChange: partOf(onChange, name),
  });
  return (
    <SpaceBetween size="m">
      <FixedField
        path={member('DeliveryStreamType')}
        label="Source"
        options={SOURCE_TYPES}
        start={start.DeliveryStreamType}
        value={draft.DeliveryStreamType}
        required
        onChange={(type) => onChange((latest) => ({ ...latest, DeliveryStreamType: type }))}
      />
      {draft.DeliveryStreamType === DeliveryStreamType.DirectPut && (
        <DirectPutFields {...group('DirectPutSourceConfiguration')} />
      )}
      {draft.DeliveryStreamType === DeliveryStreamType.KinesisStreamAsSource && (
        <KinesisFields {...group('KinesisStreamSourceConfiguration')} />
      )}
      {draft.DeliveryStreamType === DeliveryStreamType.MSKAsSource && (
        <MskFields {...group('MSKSourceConfiguration')} />
      )}
      {draft.DeliveryStreamType === DeliveryStreamType.DatabaseAsSource && (
        <DatabaseFields {...group('DatabaseSourceConfiguration')} />
      )}
    </SpaceBetween>
  );
}
