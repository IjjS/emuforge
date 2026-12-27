import SpaceBetween from '@cloudscape-design/components/space-between';

import { bucketArnChoices, s3KeyChoices } from '../../choices/common/sources';
import { partOf, type GroupProps } from './contract';
import { FixedField, TextField } from './controls';
import { useFields } from './fields-context';
import { OptionalSection } from './form-fields';
import { BufferingFields, LoggingFields } from './group-fields';
import { BUFFERING_LIMITS, type BufferingLimits } from './groups';
import { HeldField, RoleField } from './held-field';
import { COMPRESSION_FORMATS, ENCRYPTION_CHOICES, type EncryptionChoice, type FixedOption } from './options';
import { ERROR_PREFIX_GUIDANCE, PREFIX_GUIDANCE, type EncryptionDraft, type S3Draft } from './s3';

const BOTH: FixedOption<'both'> = {
  value: 'both',
  label: 'No encryption and a KMS key',
  description: 'The stream holds both settings. Both are kept until you choose one.',
};

export function EncryptionFields({ path, start, draft, onChange }: GroupProps<EncryptionDraft>) {
  const { connection } = useFields();
  return (
    <SpaceBetween size="m">
      <FixedField<EncryptionChoice | 'both'>
        path={`${path}.NoEncryptionConfig`}
        label="Object encryption - optional"
        options={draft.choice === 'both' ? [BOTH, ...ENCRYPTION_CHOICES] : ENCRYPTION_CHOICES}
        start={start.choice}
        value={draft.choice}
        onChange={(choice) => onChange((latest) => ({ ...latest, choice }))}
      />
      {(draft.choice === 'kms' || draft.choice === 'both') && (
        <HeldField
          path={`${path}.AWSKMSKeyARN`}
          label="KMS key"
          things="KMS keys"
          source={s3KeyChoices(connection.engineOrigin)}
          start={start.key}
          value={draft.key}
          onChange={(key) => onChange(() => ({ choice: 'kms', key }))}
        />
      )}
    </SpaceBetween>
  );
}

/** An S3 location by itself. `title` tells it from another one on the page: "Backup". */
export function S3Fields({
  path,
  title,
  start,
  draft,
  onChange,
  buffering = BUFFERING_LIMITS.s3,
}: GroupProps<S3Draft> & { title: string; buffering?: BufferingLimits }) {
  const { connection } = useFields();
  const optionalPaths = ['BufferingHints', 'CompressionFormat', 'EncryptionConfiguration', 'CloudWatchLoggingOptions'];
  return (
    <div role="group" aria-label={title}>
      <SpaceBetween size="m">
        <HeldField
          path={`${path}.BucketARN`}
          label="Bucket"
          things="buckets"
          source={bucketArnChoices(connection.engineOrigin)}
          start={start.BucketARN}
          value={draft.BucketARN}
          onChange={(BucketARN) => onChange((latest) => ({ ...latest, BucketARN }))}
        />
        <RoleField
          path={`${path}.RoleARN`}
          start={start.RoleARN}
          value={draft.RoleARN}
          onChange={(RoleARN) => onChange((latest) => ({ ...latest, RoleARN }))}
        />
        <TextField
          path={`${path}.Prefix`}
          label="Prefix - optional"
          constraint={PREFIX_GUIDANCE}
          value={draft.Prefix}
          onChange={(Prefix) => onChange((latest) => ({ ...latest, Prefix }))}
        />
        <TextField
          path={`${path}.ErrorOutputPrefix`}
          label="Error output prefix - optional"
          constraint={`${ERROR_PREFIX_GUIDANCE} ${PREFIX_GUIDANCE}`}
          value={draft.ErrorOutputPrefix}
          onChange={(ErrorOutputPrefix) => onChange((latest) => ({ ...latest, ErrorOutputPrefix }))}
        />
        <OptionalSection
          header="Buffering, compression, encryption and logging - optional"
          paths={optionalPaths.map((member) => `${path}.${member}`)}
          // A partitioned destination needs a buffer size, and an edit shows what the stream holds.
          defaultExpanded={start.BucketARN !== undefined || buffering.size.required === true}
        >
          <SpaceBetween size="m">
            <BufferingFields
              path={`${path}.BufferingHints`}
              start={start.BufferingHints}
              draft={draft.BufferingHints}
              onChange={partOf(onChange, 'BufferingHints')}
              limits={buffering}
            />
            <FixedField
              path={`${path}.CompressionFormat`}
              label="Compression format - optional"
              options={COMPRESSION_FORMATS}
              start={start.CompressionFormat}
              value={draft.CompressionFormat}
              onChange={(CompressionFormat) => onChange((latest) => ({ ...latest, CompressionFormat }))}
            />
            <EncryptionFields
              path={`${path}.EncryptionConfiguration`}
              start={start.EncryptionConfiguration}
              draft={draft.EncryptionConfiguration}
              onChange={partOf(onChange, 'EncryptionConfiguration')}
            />
            <LoggingFields
              path={`${path}.CloudWatchLoggingOptions`}
              start={start.CloudWatchLoggingOptions}
              draft={draft.CloudWatchLoggingOptions}
              onChange={partOf(onChange, 'CloudWatchLoggingOptions')}
            />
          </SpaceBetween>
        </OptionalSection>
      </SpaceBetween>
    </div>
  );
}
