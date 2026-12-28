import Box from '@cloudscape-design/components/box';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { partOf, type GroupProps } from '../common/contract';
import { BooleanField, FixedField, TextField } from '../common/controls';
import { OptionalSection } from '../common/form-fields';
import { RetryFields } from '../common/group-fields';
import { ProcessingFields } from '../common/processing-fields';
import { S3Fields } from '../common/s3-fields';
import { ConversionFields } from './conversion-fields';
import {
  BACKUP_MODES,
  backsUp,
  extendedS3Buffering,
  EXTENSION_GUIDANCE,
  isEdit,
  isPartitioned,
  TIME_ZONE_GUIDANCE,
  type ExtendedS3Draft,
} from './extended-s3';

/** A setting the stream holds and an edit cannot change, with the reason. */
function FixedSetting({ label, value, reason }: { label: string; value: string; reason: string }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <Box>{value}</Box>
      <Box color="text-body-secondary" fontSize="body-s">
        {reason}
      </Box>
    </div>
  );
}

function PartitioningFields({ path, start, draft, onChange }: GroupProps<ExtendedS3Draft>) {
  const [before, now] = [start.DynamicPartitioningConfiguration, draft.DynamicPartitioningConfiguration];
  const change = partOf(onChange, 'DynamicPartitioningConfiguration');
  return (
    <SpaceBetween size="m">
      {isEdit(start) ? (
        <FixedSetting
          label="Dynamic partitioning"
          value={isPartitioned(start) ? 'On' : 'Off'}
          reason="It is chosen when the stream is created and cannot be changed."
        />
      ) : (
        <BooleanField
          path={`${path}.Enabled`}
          label="Dynamic partitioning"
          constraint="It cannot be changed once the stream is created."
          on="Asks for objects partitioned by keys in the prefix. Needs a buffer size of 64–128 MB."
          off="Asks for objects without partitions."
          start={before.Enabled}
          value={now.Enabled}
          onChange={(Enabled) => change((latest) => ({ ...latest, Enabled }))}
        />
      )}
      {isPartitioned(draft) && (
        <RetryFields
          path={`${path}.RetryOptions`}
          start={before.RetryOptions}
          draft={now.RetryOptions}
          onChange={partOf(change, 'RetryOptions')}
        />
      )}
    </SpaceBetween>
  );
}

function BackupFields({ path, start, draft, onChange }: GroupProps<ExtendedS3Draft>) {
  const reason = 'Once enabled, S3 backup cannot be turned off here.';
  return (
    <SpaceBetween size="m">
      {backsUp(start) ? (
        <FixedSetting label="S3 backup" value="Enabled" reason={reason} />
      ) : (
        <FixedField
          path={`${path}.S3BackupMode`}
          label="S3 backup"
          constraint={reason}
          options={BACKUP_MODES}
          start={start.S3BackupMode}
          value={draft.S3BackupMode}
          onChange={(S3BackupMode) => onChange((latest) => ({ ...latest, S3BackupMode }))}
        />
      )}
      {backsUp(draft) && (
        <S3Fields
          path={`${path}.S3BackupConfiguration`}
          title="Backup"
          start={start.S3BackupConfiguration}
          draft={draft.S3BackupConfiguration}
          onChange={partOf(onChange, 'S3BackupConfiguration')}
        />
      )}
    </SpaceBetween>
  );
}

/** The settings of a primary S3 destination, for a create and an edit alike. */
export function ExtendedS3Fields({ path, start, draft, onChange }: GroupProps<ExtendedS3Draft>) {
  const partitioning = `${path}.DynamicPartitioningConfiguration`;
  const processing = `${path}.ProcessingConfiguration`;
  const conversion = `${path}.DataFormatConversionConfiguration`;
  return (
    <SpaceBetween size="l">
      <S3Fields
        path={path}
        title="Destination"
        start={start}
        draft={draft}
        onChange={(update) => onChange((latest) => ({ ...latest, ...update(latest) }))}
        buffering={extendedS3Buffering(draft)}
      />
      <TextField
        path={`${path}.FileExtension`}
        label="File extension - optional"
        constraint={EXTENSION_GUIDANCE}
        value={draft.FileExtension}
        onChange={(FileExtension) => onChange((latest) => ({ ...latest, FileExtension }))}
      />
      <TextField
        path={`${path}.CustomTimeZone`}
        label="Time zone - optional"
        constraint={TIME_ZONE_GUIDANCE}
        value={draft.CustomTimeZone}
        onChange={(CustomTimeZone) => onChange((latest) => ({ ...latest, CustomTimeZone }))}
      />
      <OptionalSection
        header="Dynamic partitioning - optional"
        paths={[partitioning]}
        defaultExpanded={isPartitioned(start)}
      >
        <PartitioningFields path={partitioning} start={start} draft={draft} onChange={onChange} />
      </OptionalSection>
      <OptionalSection
        header="Record processing - optional"
        paths={[processing]}
        defaultExpanded={start.ProcessingConfiguration.Processors.length > 0}
      >
        <ProcessingFields
          path={processing}
          start={start.ProcessingConfiguration}
          draft={draft.ProcessingConfiguration}
          onChange={partOf(onChange, 'ProcessingConfiguration')}
        />
      </OptionalSection>
      <OptionalSection
        header="Record format conversion - optional"
        paths={[conversion]}
        defaultExpanded={start.DataFormatConversionConfiguration.stored}
      >
        <ConversionFields
          path={conversion}
          start={start.DataFormatConversionConfiguration}
          draft={draft.DataFormatConversionConfiguration}
          onChange={partOf(onChange, 'DataFormatConversionConfiguration')}
        />
      </OptionalSection>
      <OptionalSection
        header="S3 backup - optional"
        paths={[`${path}.S3BackupMode`, `${path}.S3BackupConfiguration`]}
        defaultExpanded={backsUp(start)}
      >
        <BackupFields path={path} start={start} draft={draft} onChange={onChange} />
      </OptionalSection>
    </SpaceBetween>
  );
}
