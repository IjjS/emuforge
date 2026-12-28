import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { matchesKmsKeyReference } from '../../../components/kms-key-reference';
import { nameIdentity } from '../../../components/name-identity';
import { useAthenaPage } from '../shared/visit';
import { bucketChoices, keyChoices } from './choices';
import { HeldField, type HeldFieldProps } from './held-field';
import { isLocationBucket, locationDraft, type LocationDraft } from './location';

interface LocationFieldsProps {
  /** What the location is for, before "bucket" and "prefix": "Output". */
  noun: string;
  /** The location as saved, `undefined` for none. */
  saved: string | undefined;
  value: LocationDraft;
  onChange: (value: LocationDraft) => void;
  /** The first choice of the bucket: no location, or the saved one removed. */
  unset?: HeldFieldProps<never>['unset'];
}

/** An S3 location as a listed bucket and a typed prefix. Send `locationInput(value, saved)`. */
export function LocationFields({ noun, saved, value, onChange, unset }: LocationFieldsProps) {
  const { visit } = useAthenaPage();
  const { bucket, prefix, other } = value;
  return (
    <SpaceBetween size="l">
      <HeldField
        label={`${noun} bucket`}
        things="buckets"
        source={bucketChoices(visit.endpoint)}
        saved={locationDraft(saved).bucket}
        value={other ?? bucket}
        matches={(listed, name) => isLocationBucket(listed, { bucket: name, prefix: '' })}
        unlisted={other !== undefined}
        unset={unset}
        tagsInListOnly
        onChange={(name) => onChange({ bucket: name, prefix })}
      />
      <FormField
        label={`${noun} prefix`}
        constraintText={
          bucket === undefined ? 'Choose a bucket first.' : `Sent after s3://${nameIdentity(bucket)}/ exactly as typed.`
        }
      >
        <Input
          value={bucket === undefined ? '' : prefix}
          disabled={bucket === undefined}
          onChange={({ detail }) => onChange({ ...value, prefix: detail.value })}
        />
      </FormField>
    </SpaceBetween>
  );
}

type KeyFieldProps = Pick<
  HeldFieldProps<never>,
  'description' | 'constraint' | 'error' | 'saved' | 'value' | 'onChange' | 'unset' | 'lockedBy'
> & { label?: string };

/** A KMS key. A new choice is sent as the key's ARN, and a saved alias or ID stays as saved. */
export function KeyField({ label = 'KMS key', ...props }: KeyFieldProps) {
  const { visit } = useAthenaPage();
  return (
    <HeldField
      {...props}
      label={label}
      things="KMS keys"
      source={keyChoices(visit.endpoint)}
      matches={matchesKmsKeyReference}
    />
  );
}
