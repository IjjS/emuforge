import {
  SnowflakeDataLoadingOption,
  type SnowflakeDestinationConfiguration,
  type SnowflakeDestinationDescription,
  type SnowflakeDestinationUpdate,
  type SnowflakeRoleConfiguration,
  type SnowflakeS3BackupMode,
} from '@aws-sdk/client-firehose';

import { errorsOf, groupInput, textInput, under, type FieldErrors } from '../common/contract';
import { BUFFERING_LIMITS } from '../common/groups';
import { fixedOptions } from '../common/options';
import {
  backupModes,
  deliveryConfiguration,
  deliveryDraft,
  deliveryErrors,
  deliveryUpdate,
  membersChanged,
  membersSet,
  updateOf,
  type DeliveryDraft,
} from './delivery';
import { replacedText, textError } from './texts';

export const SNOWFLAKE_BUFFERING = BUFFERING_LIMITS.snowflake;
export const SNOWFLAKE_BACKUP = backupModes('FailedDataOnly', 'AllData', { permanent: true });

export const DATA_LOADING_OPTIONS = fixedOptions<SnowflakeDataLoadingOption>({
  [SnowflakeDataLoadingOption.JSON_MAPPING]: 'Asks for each JSON key to go to the column of its name.',
  [SnowflakeDataLoadingOption.VARIANT_CONTENT_MAPPING]: 'Asks for the whole record to go to the content column.',
  [SnowflakeDataLoadingOption.VARIANT_CONTENT_AND_METADATA_MAPPING]:
    'Asks for the record to go to the content column and its metadata to the metadata column.',
});

export interface SnowflakeRoleDraft {
  Enabled: boolean | undefined;
  SnowflakeRole: string;
}

/** The members that are one text each. */
type SnowflakeText =
  'AccountUrl' | 'User' | 'Database' | 'Schema' | 'Table' | 'MetaDataColumnName' | 'ContentColumnName';

export interface SnowflakeDraft extends Record<SnowflakeText, string> {
  stored: boolean;
  RoleARN: string | undefined;
  SnowflakeRoleConfiguration: SnowflakeRoleDraft;
  DataLoadingOption: SnowflakeDataLoadingOption | undefined;
  /** The name of an endpoint service. An update does not take it. */
  PrivateLinkVpceId: string | undefined;
  delivery: DeliveryDraft<SnowflakeS3BackupMode>;
}

export function snowflakeDraft(held?: SnowflakeDestinationDescription): SnowflakeDraft {
  return {
    stored: held !== undefined,
    AccountUrl: held?.AccountUrl ?? '',
    User: held?.User ?? '',
    SnowflakeRoleConfiguration: {
      Enabled: held?.SnowflakeRoleConfiguration?.Enabled,
      SnowflakeRole: held?.SnowflakeRoleConfiguration?.SnowflakeRole ?? '',
    },
    RoleARN: held?.RoleARN,
    Database: held?.Database ?? '',
    Schema: held?.Schema ?? '',
    Table: held?.Table ?? '',
    DataLoadingOption: held?.DataLoadingOption,
    MetaDataColumnName: held?.MetaDataColumnName ?? '',
    ContentColumnName: held?.ContentColumnName ?? '',
    PrivateLinkVpceId: held?.SnowflakeVpcConfiguration?.PrivateLinkVpceId,
    delivery: deliveryDraft(held),
  };
}

const ACCOUNT_DOMAIN = '.snowflakecomputing.com';
const MAX_URL = 2048;
const MAX_NAME = 255;

export const ACCOUNT_URL_GUIDANCE = `Up to ${String(MAX_URL)} characters, ending in ${ACCOUNT_DOMAIN}.`;
export const SNOWFLAKE_NAME_GUIDANCE = `1–${String(MAX_NAME)} characters.`;

function roleErrors(draft: SnowflakeRoleDraft, start: SnowflakeRoleDraft): FieldErrors {
  if (draft.Enabled === start.Enabled && draft.SnowflakeRole === start.SnowflakeRole) return {};
  return errorsOf({
    SnowflakeRole: textError(draft.SnowflakeRole, start.SnowflakeRole, false, {
      missing: draft.Enabled === true ? 'Enter a Snowflake role.' : undefined,
      max: MAX_NAME,
    }),
  });
}

export function snowflakeErrors(draft: SnowflakeDraft, start: SnowflakeDraft): FieldErrors {
  const required = (member: SnowflakeText, missing: string) =>
    textError(draft[member], start[member], draft.stored, { missing, max: MAX_NAME });
  // The API takes no empty name, so one the stream holds can be changed and not removed.
  const kept = (member: SnowflakeText) =>
    textError(draft[member], start[member], draft.stored, {
      missing: start[member] === '' ? undefined : 'Enter a name. The one the stream holds cannot be removed.',
      max: MAX_NAME,
    });
  return {
    ...errorsOf({
      AccountUrl: textError(draft.AccountUrl, start.AccountUrl, draft.stored, {
        missing: 'Enter an account URL.',
        max: MAX_URL,
        invalid: (text) =>
          text.length > ACCOUNT_DOMAIN.length && text.endsWith(ACCOUNT_DOMAIN)
            ? undefined
            : `Enter a URL that ends in ${ACCOUNT_DOMAIN}.`,
      }),
      User: kept('User'),
    }),
    ...under(
      'SnowflakeRoleConfiguration',
      roleErrors(draft.SnowflakeRoleConfiguration, start.SnowflakeRoleConfiguration),
    ),
    ...errorsOf({
      RoleARN: draft.RoleARN === undefined ? 'Choose a role.' : undefined,
      Database: required('Database', 'Enter a database.'),
      Schema: required('Schema', 'Enter a schema.'),
      Table: required('Table', 'Enter a table.'),
      ContentColumnName: kept('ContentColumnName'),
      MetaDataColumnName: kept('MetaDataColumnName'),
    }),
    ...deliveryErrors(draft.delivery, start.delivery, SNOWFLAKE_BUFFERING),
  };
}

function roleInput(
  { Enabled, SnowflakeRole }: SnowflakeRoleDraft,
  held: SnowflakeRoleConfiguration | undefined,
): SnowflakeRoleConfiguration | undefined {
  return groupInput(held, { Enabled, SnowflakeRole: replacedText(SnowflakeRole, held?.SnowflakeRole) });
}

function snowflakeMembers(draft: SnowflakeDraft, held: SnowflakeDestinationDescription | undefined) {
  return {
    AccountUrl: textInput(draft.AccountUrl, held?.AccountUrl),
    Database: textInput(draft.Database, held?.Database),
    Schema: textInput(draft.Schema, held?.Schema),
    Table: textInput(draft.Table, held?.Table),
    RoleARN: draft.RoleARN,
    User: textInput(draft.User, held?.User),
    SnowflakeRoleConfiguration: roleInput(draft.SnowflakeRoleConfiguration, held?.SnowflakeRoleConfiguration),
    DataLoadingOption: draft.DataLoadingOption,
    MetaDataColumnName: textInput(draft.MetaDataColumnName, held?.MetaDataColumnName),
    ContentColumnName: textInput(draft.ContentColumnName, held?.ContentColumnName),
  };
}

export function snowflakeConfiguration(draft: SnowflakeDraft): SnowflakeDestinationConfiguration {
  const { AccountUrl, Database, Schema, Table, RoleARN, ...others } = snowflakeMembers(draft, undefined);
  const { PrivateLinkVpceId } = draft;
  return {
    AccountUrl,
    Database,
    Schema,
    Table,
    RoleARN,
    ...membersSet(others),
    ...(PrivateLinkVpceId !== undefined && { SnowflakeVpcConfiguration: { PrivateLinkVpceId } }),
    ...deliveryConfiguration(draft.delivery),
  };
}

export function snowflakeUpdate(
  draft: SnowflakeDraft,
  held: SnowflakeDestinationDescription,
): SnowflakeDestinationUpdate | undefined {
  return updateOf<SnowflakeDestinationUpdate>({
    ...membersChanged(snowflakeMembers(draft, held), held),
    ...deliveryUpdate(draft.delivery, held),
  });
}
