import type { ResultConfiguration } from '@aws-sdk/client-athena';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { FixedField, RemovableTextField } from './controls';
import { KeyField, LocationFields } from './resource-fields';
import { OWNER_RULE, type ResultDraft, type ResultErrors } from './result';
import { ACL_OPTIONS, ENCRYPTION_MODES, NOT_SET, unsetFor } from './settings';

interface ResultFieldsProps {
  /** The group's settings as read, on an edit. They bring the "Remove" choices with them. */
  saved?: ResultConfiguration | undefined;
  draft: ResultDraft;
  onChange: (draft: ResultDraft) => void;
  /** What to show beside the fields, from `resultErrors`. */
  errors?: ResultErrors;
}

/** Where results go and how, the same for a run, a create and an edit of a work group. */
export function ResultFields({ saved, draft, onChange, errors = {} }: ResultFieldsProps) {
  const savedMode = saved?.EncryptionConfiguration?.EncryptionOption;
  const change = (part: Partial<ResultDraft>) => onChange({ ...draft, ...part });
  return (
    <SpaceBetween size="l">
      <LocationFields
        noun="Output"
        saved={saved?.OutputLocation}
        value={draft.location}
        unset={unsetFor(saved?.OutputLocation, 'output location')}
        onChange={(location) => change({ location })}
      />
      <RemovableTextField
        label="Expected bucket owner"
        constraint={OWNER_RULE}
        error={errors.owner}
        setting="expected bucket owner"
        removable={saved?.ExpectedBucketOwner !== undefined}
        inputMode="numeric"
        value={draft.owner}
        onChange={(owner) => change({ owner })}
      />
      <FixedField
        label="Object ownership"
        options={ACL_OPTIONS}
        unset={unsetFor(saved?.AclConfiguration?.S3AclOption, 'object ownership')}
        value={draft.acl}
        onChange={(acl) => change({ acl })}
      />
      <FixedField
        label="Encryption mode"
        error={errors.mode}
        options={ENCRYPTION_MODES}
        unset={unsetFor(savedMode, 'encryption mode and KMS key')}
        value={draft.mode}
        onChange={(mode) => change({ mode })}
      />
      <KeyField
        saved={saved?.EncryptionConfiguration?.KmsKey}
        value={draft.key}
        unset={NOT_SET}
        // Removing the saved mode takes its key with it.
        lockedBy={savedMode !== undefined && draft.mode === undefined ? 'an encryption mode' : undefined}
        onChange={(key) => change({ key })}
      />
    </SpaceBetween>
  );
}
