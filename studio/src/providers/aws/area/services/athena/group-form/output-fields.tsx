import type { ResultConfiguration } from '@aws-sdk/client-athena';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { FixedField, RemovableTextField } from '../results/controls';
import { KeyField, LocationFields } from '../results/resource-fields';
import { OWNER_RULE, type ResultDraft, type ResultErrors } from '../results/result';
import { ACL_OPTIONS, ENCRYPTION_MODES, unsetFor } from '../results/settings';

// The fields of `ResultFields` in two parts, so a work group can keep the encryption of its results closed.

interface OutputFieldsProps {
  /** The group's settings as read, on an edit. */
  saved: ResultConfiguration | undefined;
  draft: ResultDraft;
  onChange: (draft: ResultDraft) => void;
  errors: ResultErrors;
}

export function OutputFields({ saved, draft, onChange, errors }: OutputFieldsProps) {
  return (
    <SpaceBetween size="l">
      <LocationFields
        noun="Output"
        saved={saved?.OutputLocation}
        value={draft.location}
        unset={unsetFor(saved?.OutputLocation, 'output location')}
        onChange={(location) => onChange({ ...draft, location })}
      />
      <RemovableTextField
        label="Expected bucket owner"
        constraint={OWNER_RULE}
        error={errors.owner}
        setting="expected bucket owner"
        removable={saved?.ExpectedBucketOwner !== undefined}
        inputMode="numeric"
        value={draft.owner}
        onChange={(owner) => onChange({ ...draft, owner })}
      />
      <FixedField
        label="Object ownership"
        options={ACL_OPTIONS}
        unset={unsetFor(saved?.AclConfiguration?.S3AclOption, 'object ownership')}
        value={draft.acl}
        onChange={(acl) => onChange({ ...draft, acl })}
      />
    </SpaceBetween>
  );
}

export function EncryptionFields({ saved, draft, onChange, errors }: OutputFieldsProps) {
  const { EncryptionOption: savedMode, KmsKey: savedKey } = saved?.EncryptionConfiguration ?? {};
  return (
    <SpaceBetween size="l">
      <FixedField
        label="Encryption mode"
        error={errors.mode}
        options={ENCRYPTION_MODES}
        unset={unsetFor(savedMode, 'encryption mode and KMS key')}
        value={draft.mode}
        onChange={(mode) => onChange({ ...draft, mode })}
      />
      <KeyField
        description="Needs an encryption mode. The key is sent with any mode, SSE_S3 included."
        saved={savedKey}
        value={draft.key}
        // The mode and key are sent together, so leaving out a saved key clears it.
        unset={unsetFor(savedKey, 'KMS key')}
        // Removing the saved mode takes its key with it.
        lockedBy={savedMode !== undefined && draft.mode === undefined ? 'an encryption mode' : undefined}
        onChange={(key) => onChange({ ...draft, key })}
      />
    </SpaceBetween>
  );
}
