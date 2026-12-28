import type { AclConfiguration, EncryptionConfiguration } from '@aws-sdk/client-athena';

// What the fields of a run, a create and an edit of a work group say of their settings.

/** One choice of a fixed set, under its own name. */
export interface FixedOption<T extends string> {
  value: T;
  description: string;
}

/** The first choice of a field, which chooses no value. */
export interface Unset {
  label: string;
  description: string;
}

export const NOT_SET: Unset = { label: 'Not set', description: 'Leave this setting out of the request.' };

/** The first choice where the API can clear the saved value. `setting` stands inside a sentence. */
export const removeSaved = (setting: string): Unset => ({
  label: 'Remove',
  description: `Clear the saved ${setting}.`,
});

/** `Remove` where the group holds a value, and `Not set` on a run, a create or a group without one. */
export function unsetFor(saved: unknown, setting: string): Unset {
  return saved === undefined ? NOT_SET : removeSaved(setting);
}

/** A typed value that an edit can also clear. The text is kept while `removed` is on, so turning it off restores it. */
export interface RemovableText {
  text: string;
  removed: boolean;
}

export const removableText = (saved: string | undefined): RemovableText => ({ text: saved ?? '', removed: false });

export type AclOption = NonNullable<AclConfiguration['S3AclOption']>;
export type EncryptionMode = NonNullable<EncryptionConfiguration['EncryptionOption']>;

export const ACL_OPTIONS: readonly FixedOption<AclOption>[] = [
  { value: 'BUCKET_OWNER_FULL_CONTROL', description: 'Request full control for the bucket owner.' },
];

export const ENCRYPTION_MODES: readonly FixedOption<EncryptionMode>[] = [
  { value: 'SSE_S3', description: 'Request S3 server-side encryption.' },
  { value: 'SSE_KMS', description: 'Request server-side encryption with KMS.' },
  { value: 'CSE_KMS', description: 'Request client-side encryption with KMS.' },
];
