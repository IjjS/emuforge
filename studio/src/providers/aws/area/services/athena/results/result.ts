import type { EncryptionConfiguration, ResultConfiguration, ResultConfigurationUpdates } from '@aws-sdk/client-athena';

import { locationDraft, locationInput, type LocationDraft } from './location';
import { removableText, type AclOption, type EncryptionMode, type RemovableText } from './settings';

// The result settings of a run, a create and an edit of a work group.
//
// saved   The group's `ResultConfiguration` as read, on an edit. Leave it out on a run and a create.
// draft   What the fields hold. A choice is `undefined` for "Not set", or for "Remove" where `saved` has a value.
// send    `resultConfiguration(draft)` on a run and a create, `resultUpdates(draft, saved)` on an edit. Both are
//         `undefined` when there is nothing to send. Send only while `resultErrors(draft, saved)` is empty.

export interface ResultDraft {
  location: LocationDraft;
  owner: RemovableText;
  acl: AclOption | undefined;
  mode: EncryptionMode | undefined;
  /** The reference to send, an alias or an ID as saved until another key is chosen. */
  key: string | undefined;
}

export function resultDraft(saved?: ResultConfiguration): ResultDraft {
  return {
    location: locationDraft(saved?.OutputLocation),
    owner: removableText(saved?.ExpectedBucketOwner),
    acl: saved?.AclConfiguration?.S3AclOption,
    mode: saved?.EncryptionConfiguration?.EncryptionOption,
    key: saved?.EncryptionConfiguration?.KmsKey,
  };
}

export interface ResultErrors {
  owner?: string;
  mode?: string;
}

export const OWNER_RULE = '12 digits.';

/** Whether the text is an account number as the emulator takes it. */
const isAccountNumber = (text: string) => /^\d{12}$/.test(text);

/** A saved value that was not changed is not judged, so it never blocks another change. */
export function resultErrors({ owner, mode, key }: ResultDraft, saved?: ResultConfiguration): ResultErrors {
  const { text, removed } = owner;
  const changed = text !== (saved?.ExpectedBucketOwner ?? '');
  return {
    ...(!removed && changed && !isAccountNumber(text) && { owner: 'Enter an account number of 12 digits.' }),
    // With a saved mode, no mode means "Remove", which takes the key with it.
    ...(mode === undefined &&
      key !== undefined &&
      saved?.EncryptionConfiguration?.EncryptionOption === undefined && {
        mode: 'Choose an encryption mode for the KMS key.',
      }),
  };
}

/** The mode with its key. The emulator replaces them together, so a key that is left out is gone. */
function encryptionInput({ mode, key }: ResultDraft): EncryptionConfiguration | undefined {
  return mode === undefined ? undefined : { EncryptionOption: mode, ...(key !== undefined && { KmsKey: key }) };
}

const orNothing = <T extends object>(members: T): T | undefined =>
  Object.keys(members).length === 0 ? undefined : members;

export function resultConfiguration(draft: ResultDraft): ResultConfiguration | undefined {
  const { location, owner, acl } = draft;
  const OutputLocation = locationInput(location);
  const EncryptionConfiguration = encryptionInput(draft);
  return orNothing({
    ...(OutputLocation !== undefined && { OutputLocation }),
    ...(owner.text !== '' && { ExpectedBucketOwner: owner.text }),
    ...(acl !== undefined && { AclConfiguration: { S3AclOption: acl } }),
    ...(EncryptionConfiguration !== undefined && { EncryptionConfiguration }),
  });
}

/** The settings that differ from the saved ones. A saved one that was removed gives its flag and no value. */
export function resultUpdates(
  draft: ResultDraft,
  saved: ResultConfiguration = {},
): ResultConfigurationUpdates | undefined {
  const { location, owner, acl, mode, key } = draft;
  const updates: ResultConfigurationUpdates = {};

  const OutputLocation = locationInput(location, saved.OutputLocation);
  if (OutputLocation !== saved.OutputLocation) {
    if (OutputLocation === undefined) updates.RemoveOutputLocation = true;
    else updates.OutputLocation = OutputLocation;
  }

  if (saved.ExpectedBucketOwner !== undefined && owner.removed) updates.RemoveExpectedBucketOwner = true;
  else if (owner.text !== (saved.ExpectedBucketOwner ?? '')) updates.ExpectedBucketOwner = owner.text;

  if (acl !== saved.AclConfiguration?.S3AclOption) {
    if (acl === undefined) updates.RemoveAclConfiguration = true;
    else updates.AclConfiguration = { S3AclOption: acl };
  }

  const { EncryptionOption, KmsKey } = saved.EncryptionConfiguration ?? {};
  const EncryptionConfiguration = encryptionInput(draft);
  if (EncryptionConfiguration === undefined) {
    if (EncryptionOption !== undefined) updates.RemoveEncryptionConfiguration = true;
  } else if (mode !== EncryptionOption || key !== KmsKey) {
    updates.EncryptionConfiguration = EncryptionConfiguration;
  }

  return orNothing(updates);
}
