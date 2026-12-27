import {
  encryptionInput,
  encryptionKeyError,
  NO_ENCRYPTION,
  sameEncryption,
  type EncryptionDraft,
} from '../../actions/encryption-draft';
import { checkTagRows, type TagRow } from '../../../../lib/tag-rows';
import { errorsOf, same, under, type FieldErrors } from '../../forms/common/contract';
import {
  DESTINATION_FORMS,
  destinationInput,
  takesKind,
  type DestinationDrafts,
} from '../../forms/destination/families';
import {
  DATABASE_DESTINATION,
  sourceDraft,
  sourceErrors,
  sourceInput,
  type SourceDraft,
} from '../../forms/sources/sources';
import type { DestinationKind } from '../../requests/readings';
import type { CreateStreamInput } from '../../requests/streams';

export interface CreateDraft {
  name: string;
  source: SourceDraft;
  /** The kind picked. A source that cannot have it hides it (`destinationKind`), and another one brings it back. */
  kind: DestinationKind | undefined;
  /** What was entered for each kind. Only the shown kind is checked and sent. */
  destinations: DestinationDrafts;
  encryption: EncryptionDraft;
  tags: readonly TagRow[];
}

export function createDraft(): CreateDraft {
  return {
    name: '',
    source: sourceDraft(),
    kind: undefined,
    destinations: {
      S3: DESTINATION_FORMS.S3.draft(undefined),
      Redshift: DESTINATION_FORMS.Redshift.draft(undefined),
      Elasticsearch: DESTINATION_FORMS.Elasticsearch.draft(undefined),
      OpenSearch: DESTINATION_FORMS.OpenSearch.draft(undefined),
      OpenSearchServerless: DESTINATION_FORMS.OpenSearchServerless.draft(undefined),
      Splunk: DESTINATION_FORMS.Splunk.draft(undefined),
      HttpEndpoint: DESTINATION_FORMS.HttpEndpoint.draft(undefined),
      Snowflake: DESTINATION_FORMS.Snowflake.draft(undefined),
      Iceberg: DESTINATION_FORMS.Iceberg.draft(undefined),
    },
    encryption: NO_ENCRYPTION,
    tags: [],
  };
}

/** The kind the stream would get: none while the source cannot have the one picked. */
export function destinationKind({ kind, source }: CreateDraft): DestinationKind | undefined {
  return kind !== undefined && takesKind(source.DeliveryStreamType, kind) ? kind : undefined;
}

export const NAME_GUIDANCE = '1–64 characters. Use letters A–Z or a–z, digits, periods, underscores or hyphens.';

function nameError(name: string): string | undefined {
  if (name === '') return 'Enter a name.';
  if (name.length > 64) return 'Use up to 64 characters.';
  return /^[a-zA-Z0-9._-]+$/.test(name)
    ? undefined
    : 'Use letters A–Z or a–z, digits, periods, underscores or hyphens.';
}

export function checkTags(rows: readonly TagRow[]) {
  return checkTagRows(rows, undefined, { awsPrefix: true, blankRows: true, lengths: true });
}

function destinationErrors<Kind extends DestinationKind>(
  kind: Kind,
  drafts: DestinationDrafts,
  start: DestinationDrafts,
): FieldErrors {
  return under('Destination', DESTINATION_FORMS[kind].errors(drafts[kind], start[kind]));
}

/** The errors in the order of the fields. `Tags` stands for every row: its field shows which. */
export function createErrors(draft: CreateDraft, start: CreateDraft): FieldErrors {
  const kind = destinationKind(draft);
  return {
    ...errorsOf({ DeliveryStreamName: nameError(draft.name) }),
    ...under('Source', sourceErrors(draft.source)),
    ...(kind === undefined
      ? { DestinationKind: draft.kind === undefined ? 'Choose a destination.' : DATABASE_DESTINATION }
      : destinationErrors(kind, draft.destinations, start.destinations)),
    ...errorsOf({
      EncryptionKey: encryptionKeyError(draft.encryption),
      Tags: checkTags(draft.tags).firstInvalid === undefined ? undefined : 'Correct the tags.',
    }),
  };
}

export function createChanged(draft: CreateDraft, start: CreateDraft): boolean {
  const { encryption, ...others } = draft;
  const { encryption: startEncryption, ...startOthers } = start;
  return !same(others, startOthers) || !sameEncryption(encryption, startEncryption);
}

/** The request of a draft without errors. */
export function createInput(draft: CreateDraft): CreateStreamInput {
  const kind = destinationKind(draft);
  const encryption = encryptionInput(draft.encryption);
  return {
    DeliveryStreamName: draft.name,
    ...sourceInput(draft.source),
    ...(kind !== undefined && destinationInput(kind, draft.destinations[kind])),
    ...(encryption !== undefined && { DeliveryStreamEncryptionConfigurationInput: encryption }),
    ...(draft.tags.length > 0 && { Tags: draft.tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
  };
}
