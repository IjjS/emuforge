import type {
  RedshiftDestinationConfiguration,
  RedshiftDestinationDescription,
  RedshiftDestinationUpdate,
  RedshiftS3BackupMode,
} from '@aws-sdk/client-firehose';

import { changed, errorsOf, groupInput, same, textInput, under, type FieldErrors } from '../common/contract';
import { secretsDraft, secretsErrors, secretsInput, type SecretsDraft } from '../common/groups';
import { s3Configuration, s3Draft, s3Errors, s3Update, type S3Draft } from '../common/s3';
import {
  deliveryDraft,
  deliveryMembers,
  deliveryOptionErrors,
  differing,
  locationErrors,
  roleError,
  textError,
  type DeliveryDraft,
  type TextLimits,
} from './delivery';

// The Redshift family. The password is not among its fields: a stream takes one and never returns it.

export interface CopyCommandDraft {
  DataTableName: string;
  DataTableColumns: string;
  CopyOptions: string;
}

export interface RedshiftDraft extends DeliveryDraft {
  /** The choice of the cluster field: a cluster's identifier, or the address the stream holds. It is not sent. */
  cluster: string | undefined;
  /** The address of that choice, which is sent. */
  ClusterJDBCURL: string | undefined;
  Username: string;
  CopyCommand: CopyCommandDraft;
  SecretsManagerConfiguration: SecretsDraft;
  S3BackupMode: RedshiftS3BackupMode | undefined;
  /** Sent only while the backup is on. */
  S3BackupConfiguration: S3Draft;
}

export type HeldRedshift = Partial<RedshiftDestinationDescription>;

export const USERNAME_LIMITS: TextLimits = { max: 512, missing: 'Enter a username.' };
export const TABLE_LIMITS: TextLimits = { max: 512, missing: 'Enter a table name.', required: true };
export const COPY_TEXT_LIMITS: TextLimits = { max: 10240 };

export function redshiftDraft(held: HeldRedshift | undefined): RedshiftDraft {
  return {
    ...deliveryDraft(held),
    cluster: held?.ClusterJDBCURL,
    ClusterJDBCURL: held?.ClusterJDBCURL,
    Username: held?.Username ?? '',
    CopyCommand: {
      DataTableName: held?.CopyCommand?.DataTableName ?? '',
      DataTableColumns: held?.CopyCommand?.DataTableColumns ?? '',
      CopyOptions: held?.CopyCommand?.CopyOptions ?? '',
    },
    SecretsManagerConfiguration: secretsDraft(held?.SecretsManagerConfiguration),
    S3BackupMode: held?.S3BackupMode,
    S3BackupConfiguration: s3Draft(held?.S3BackupDescription),
  };
}

function copyErrors(draft: CopyCommandDraft, start: CopyCommandDraft): FieldErrors {
  return errorsOf({
    DataTableName: textError(draft.DataTableName, start.DataTableName, TABLE_LIMITS),
    DataTableColumns: textError(draft.DataTableColumns, start.DataTableColumns, COPY_TEXT_LIMITS),
    CopyOptions: textError(draft.CopyOptions, start.CopyOptions, COPY_TEXT_LIMITS),
  });
}

function backupErrors(draft: RedshiftDraft, start: RedshiftDraft): FieldErrors {
  const untouched = start.S3BackupMode === 'Enabled' && same(draft.S3BackupConfiguration, start.S3BackupConfiguration);
  return draft.S3BackupMode !== 'Enabled' || untouched
    ? {}
    : under('S3BackupConfiguration', s3Errors(draft.S3BackupConfiguration, start.S3BackupConfiguration));
}

export function redshiftErrors(draft: RedshiftDraft, start: RedshiftDraft): FieldErrors {
  return {
    ...errorsOf({
      ClusterJDBCURL: draft.ClusterJDBCURL === undefined ? 'Choose a cluster.' : undefined,
      RoleARN: roleError(draft.RoleARN),
      Username: textError(draft.Username, start.Username, USERNAME_LIMITS),
    }),
    ...under('SecretsManagerConfiguration', secretsErrors(draft.SecretsManagerConfiguration)),
    ...under('CopyCommand', copyErrors(draft.CopyCommand, start.CopyCommand)),
    ...locationErrors(draft, start),
    ...backupErrors(draft, start),
    ...deliveryOptionErrors(draft, start),
  };
}

function redshiftMembers(draft: RedshiftDraft, held: HeldRedshift | undefined) {
  const { DataTableName, DataTableColumns, CopyOptions } = draft.CopyCommand;
  return {
    ...deliveryMembers(draft, held),
    ClusterJDBCURL: draft.ClusterJDBCURL,
    CopyCommand: groupInput(held?.CopyCommand, {
      DataTableName,
      DataTableColumns: textInput(DataTableColumns, held?.CopyCommand?.DataTableColumns),
      CopyOptions: textInput(CopyOptions, held?.CopyCommand?.CopyOptions),
    }),
    Username: textInput(draft.Username, held?.Username),
    SecretsManagerConfiguration: secretsInput(draft.SecretsManagerConfiguration, held?.SecretsManagerConfiguration),
    S3BackupMode: draft.S3BackupMode,
  };
}

export function redshiftConfiguration(draft: RedshiftDraft): RedshiftDestinationConfiguration {
  const { RoleARN, ClusterJDBCURL, CopyCommand, ...others } = redshiftMembers(draft, undefined);
  return {
    RoleARN,
    ClusterJDBCURL,
    CopyCommand,
    S3Configuration: s3Configuration(draft.S3Configuration),
    ...groupInput(undefined, {
      ...others,
      S3BackupConfiguration:
        draft.S3BackupMode === 'Enabled' ? s3Configuration(draft.S3BackupConfiguration) : undefined,
    }),
  };
}

export function redshiftUpdate(draft: RedshiftDraft, held: HeldRedshift): RedshiftDestinationUpdate | undefined {
  const enabling = changed(draft.S3BackupMode, held.S3BackupMode) !== undefined;
  const { S3BackupConfiguration } = draft;
  // The emulator turns a backup on only with its location in the same request, so that one goes whole.
  const backup = enabling
    ? s3Configuration(S3BackupConfiguration, held.S3BackupDescription)
    : s3Update(S3BackupConfiguration, held.S3BackupDescription);
  return groupInput<RedshiftDestinationUpdate>(undefined, {
    ...differing(redshiftMembers(draft, held), held),
    S3Update: s3Update(draft.S3Configuration, held.S3DestinationDescription),
    S3BackupUpdate: draft.S3BackupMode === 'Enabled' ? backup : undefined,
  });
}
