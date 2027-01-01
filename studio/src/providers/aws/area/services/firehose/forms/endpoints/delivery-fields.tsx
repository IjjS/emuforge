import SpaceBetween from '@cloudscape-design/components/space-between';

import { partOf, type GroupProps } from '../common/contract';
import { FixedField } from '../common/controls';
import { OptionalSection } from '../common/form-fields';
import { BufferingFields, LoggingFields, RetryFields, SecretsFields } from '../common/group-fields';
import type { BufferingLimits } from '../common/groups';
import { ProcessingFields } from '../common/processing-fields';
import { S3Fields } from '../common/s3-fields';
import type { BackupModes, DeliveryDraft } from './delivery';
import { FieldGroup } from './parts';
import { setterOf } from './texts';

/** Names the one mode the emulator refuses to leave: a stream always has a backup mode, so none is "off". */
const backupGuidance = (permanent: string) => `Once saved as ${permanent}, it cannot be changed back here.`;

/** The settings the three families share. They stand under the path of their family, as the API nests them. */
export function DeliveryFields<Mode extends string>({
  path,
  destination,
  start,
  draft,
  onChange,
  modes: { options, permanent },
  buffering,
}: GroupProps<DeliveryDraft<Mode>> & {
  /** What the records go to, in the heading of its own settings: "Splunk". */
  destination: string;
  modes: BackupModes<Mode>;
  buffering: BufferingLimits;
}) {
  const stored = start.S3Configuration.BucketARN !== undefined;
  const settled = permanent !== undefined && start.S3BackupMode === permanent;
  const groupProps = <Key extends keyof DeliveryDraft<Mode>>(key: Key) => ({
    path: `${path}.${key}`,
    start: start[key],
    draft: draft[key],
    onChange: partOf(onChange, key),
  });
  return (
    <SpaceBetween size="l">
      <OptionalSection
        header="Secrets Manager - optional"
        paths={[`${path}.SecretsManagerConfiguration`]}
        defaultExpanded={stored}
      >
        <SecretsFields {...groupProps('SecretsManagerConfiguration')} />
      </OptionalSection>
      <FieldGroup title="S3 location">
        <FixedField
          path={`${path}.S3BackupMode`}
          label="S3 backup mode"
          constraint={permanent === undefined ? undefined : backupGuidance(permanent)}
          options={settled ? options.filter(({ value }) => value === permanent) : options}
          start={start.S3BackupMode}
          value={draft.S3BackupMode}
          onChange={setterOf(onChange, 'S3BackupMode')}
        />
        <S3Fields {...groupProps('S3Configuration')} title="S3 location settings" />
      </FieldGroup>
      <FieldGroup
        title={`Delivery to ${destination}`}
        description="These settings are apart from those of the S3 location."
      >
        <OptionalSection
          header="Buffering and retries - optional"
          paths={[`${path}.BufferingHints`, `${path}.RetryOptions`]}
          defaultExpanded={stored}
        >
          <SpaceBetween size="m">
            <BufferingFields {...groupProps('BufferingHints')} limits={buffering} />
            <RetryFields {...groupProps('RetryOptions')} />
          </SpaceBetween>
        </OptionalSection>
        <OptionalSection
          header="Record processing - optional"
          paths={[`${path}.ProcessingConfiguration`]}
          defaultExpanded={stored}
        >
          <ProcessingFields {...groupProps('ProcessingConfiguration')} />
        </OptionalSection>
        <OptionalSection
          header="Destination error logging - optional"
          paths={[`${path}.CloudWatchLoggingOptions`]}
          defaultExpanded={stored}
        >
          <LoggingFields {...groupProps('CloudWatchLoggingOptions')} />
        </OptionalSection>
      </FieldGroup>
    </SpaceBetween>
  );
}
