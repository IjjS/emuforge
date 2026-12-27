import type {
  AmazonOpenSearchServerlessDestinationConfiguration,
  AmazonOpenSearchServerlessDestinationDescription,
  AmazonOpenSearchServerlessDestinationUpdate,
  DefaultDocumentIdFormat,
  ElasticsearchBufferingHints,
  ElasticsearchDestinationConfiguration,
  ElasticsearchDestinationDescription,
  ElasticsearchDestinationUpdate,
  ElasticsearchIndexRotationPeriod,
  ElasticsearchS3BackupMode,
} from '@aws-sdk/client-firehose';

import type { DomainChoice, SearchEngine } from '../../choices/catalog/search';
import { errorsOf, groupInput, textInput, under, type FieldErrors } from '../common/contract';
import {
  BUFFERING_LIMITS,
  bufferingDraft,
  bufferingErrors,
  bufferingInput,
  type BufferingDraft,
} from '../common/groups';
import { s3Configuration, s3Update } from '../common/s3';
import {
  deliveryDraft,
  deliveryMembers,
  deliveryOptionErrors,
  differing,
  locationErrors,
  roleError,
  textError,
  type DeliveryDraft,
  type HeldDelivery,
  type TextLimits,
} from './delivery';

// The search families. Elasticsearch and OpenSearch take the same members under the same names, so one draft, the
// `domain` one, serves both and its SDK types are written with Elasticsearch's. OpenSearch Serverless has a collection
// in place of a domain and no type, rotation or document ID. A VPC is not offered: the emulator takes one and returns
// none. The backup mode is sent on a create alone, since no update takes it.

export type DomainFamily = 'Elasticsearch' | 'Amazonopensearchservice';

export const DOMAIN_ENGINES: Readonly<Record<DomainFamily, SearchEngine>> = {
  Elasticsearch: 'Elasticsearch',
  Amazonopensearchservice: 'OpenSearch',
};

export interface SearchDraft extends DeliveryDraft {
  IndexName: string;
  BufferingHints: BufferingDraft;
  S3BackupMode: ElasticsearchS3BackupMode | undefined;
}

export interface DomainDraft extends SearchDraft {
  DomainARN: string | undefined;
  ClusterEndpoint: string | undefined;
  TypeName: string;
  IndexRotationPeriod: ElasticsearchIndexRotationPeriod | undefined;
  DefaultDocumentIdFormat: DefaultDocumentIdFormat | undefined;
}

export interface ServerlessDraft extends SearchDraft {
  CollectionEndpoint: string | undefined;
}

export type HeldDomain = Partial<ElasticsearchDestinationDescription>;
export type HeldServerless = Partial<AmazonOpenSearchServerlessDestinationDescription>;

interface HeldSearch extends HeldDelivery {
  IndexName?: string | undefined;
  BufferingHints?: ElasticsearchBufferingHints | undefined;
  S3BackupMode?: ElasticsearchS3BackupMode | undefined;
}

export const INDEX_LIMITS: TextLimits = { max: 80, missing: 'Enter an index name.', required: true };
export const TYPE_LIMITS: TextLimits = { max: 100 };

function searchDraft(held: HeldSearch | undefined): SearchDraft {
  return {
    ...deliveryDraft(held),
    IndexName: held?.IndexName ?? '',
    BufferingHints: bufferingDraft(held?.BufferingHints),
    S3BackupMode: held?.S3BackupMode,
  };
}

export function domainDraft(held: HeldDomain | undefined): DomainDraft {
  return {
    ...searchDraft(held),
    DomainARN: held?.DomainARN,
    ClusterEndpoint: held?.ClusterEndpoint,
    TypeName: held?.TypeName ?? '',
    IndexRotationPeriod: held?.IndexRotationPeriod,
    DefaultDocumentIdFormat: held?.DocumentIdOptions?.DefaultDocumentIdFormat,
  };
}

export function serverlessDraft(held: HeldServerless | undefined): ServerlessDraft {
  return { ...searchDraft(held), CollectionEndpoint: held?.CollectionEndpoint };
}

type DomainMember = 'DomainARN' | 'ClusterEndpoint';

/**
 * The draft after a pick in one of the domain's two fields. Where the other one is set, it takes the same domain's
 * value, so a request never names two domains; it is emptied when the emulator returned none. The value the stream
 * holds brings back what the stream holds beside it.
 */
export function withDomain(
  draft: DomainDraft,
  start: DomainDraft,
  member: DomainMember,
  value: string | undefined,
  domain: DomainChoice | undefined,
): DomainDraft {
  const other: DomainMember = member === 'DomainARN' ? 'ClusterEndpoint' : 'DomainARN';
  const next = { ...draft, [member]: value };
  if (value === undefined || (draft[other] === undefined && start[other] === undefined)) return next;
  const beside = member === 'DomainARN' ? domain?.endpoint : domain?.arn;
  return { ...next, [other]: value === start[member] && start[other] !== undefined ? start[other] : beside };
}

export const DOMAIN_GUIDANCE = 'Choose a domain or specify a cluster endpoint.';

/** An update cannot take a held value away, so one that the picked domain lacks has to come from another domain. */
function lostError(value: string | undefined, start: string | undefined, what: string): string | undefined {
  return value === undefined && start !== undefined
    ? `The emulator has not returned ${what} for this domain. Choose another domain.`
    : undefined;
}

function domainMemberErrors(draft: DomainDraft, start: DomainDraft): FieldErrors {
  if (draft.DomainARN === undefined && draft.ClusterEndpoint === undefined) return { DomainARN: DOMAIN_GUIDANCE };
  return errorsOf({
    DomainARN: lostError(draft.DomainARN, start.DomainARN, 'an ARN'),
    ClusterEndpoint: lostError(draft.ClusterEndpoint, start.ClusterEndpoint, 'an endpoint'),
  });
}

function searchOptionErrors(draft: SearchDraft, start: SearchDraft): FieldErrors {
  return {
    ...locationErrors(draft, start),
    ...under('BufferingHints', bufferingErrors(draft.BufferingHints, start.BufferingHints, BUFFERING_LIMITS.search)),
    ...deliveryOptionErrors(draft, start),
  };
}

export function domainErrors(draft: DomainDraft, start: DomainDraft): FieldErrors {
  return {
    ...domainMemberErrors(draft, start),
    ...errorsOf({
      RoleARN: roleError(draft.RoleARN),
      IndexName: textError(draft.IndexName, start.IndexName, INDEX_LIMITS),
      TypeName: textError(draft.TypeName, start.TypeName, TYPE_LIMITS),
    }),
    ...searchOptionErrors(draft, start),
  };
}

export function serverlessErrors(draft: ServerlessDraft, start: ServerlessDraft): FieldErrors {
  return {
    ...errorsOf({
      RoleARN: roleError(draft.RoleARN),
      IndexName: textError(draft.IndexName, start.IndexName, INDEX_LIMITS),
    }),
    ...searchOptionErrors(draft, start),
  };
}

function searchMembers(draft: SearchDraft, held: HeldSearch | undefined) {
  return {
    ...deliveryMembers(draft, held),
    IndexName: draft.IndexName,
    BufferingHints: bufferingInput(draft.BufferingHints, held?.BufferingHints),
  };
}

function domainMembers(draft: DomainDraft, held: HeldDomain | undefined) {
  return {
    ...searchMembers(draft, held),
    DomainARN: draft.DomainARN,
    ClusterEndpoint: draft.ClusterEndpoint,
    TypeName: textInput(draft.TypeName, held?.TypeName),
    IndexRotationPeriod: draft.IndexRotationPeriod,
    DocumentIdOptions: groupInput(held?.DocumentIdOptions, { DefaultDocumentIdFormat: draft.DefaultDocumentIdFormat }),
  };
}

function serverlessMembers(draft: ServerlessDraft, held: HeldServerless | undefined) {
  return { ...searchMembers(draft, held), CollectionEndpoint: draft.CollectionEndpoint };
}

export function domainConfiguration(draft: DomainDraft): ElasticsearchDestinationConfiguration {
  const { RoleARN, IndexName, ...others } = domainMembers(draft, undefined);
  return {
    RoleARN,
    IndexName,
    S3Configuration: s3Configuration(draft.S3Configuration),
    ...groupInput(undefined, { ...others, S3BackupMode: draft.S3BackupMode }),
  };
}

export function serverlessConfiguration(draft: ServerlessDraft): AmazonOpenSearchServerlessDestinationConfiguration {
  const { RoleARN, IndexName, ...others } = serverlessMembers(draft, undefined);
  return {
    RoleARN,
    IndexName,
    S3Configuration: s3Configuration(draft.S3Configuration),
    ...groupInput(undefined, { ...others, S3BackupMode: draft.S3BackupMode }),
  };
}

export function domainUpdate(draft: DomainDraft, held: HeldDomain): ElasticsearchDestinationUpdate | undefined {
  return groupInput<ElasticsearchDestinationUpdate>(undefined, {
    ...differing(domainMembers(draft, held), held),
    S3Update: s3Update(draft.S3Configuration, held.S3DestinationDescription),
  });
}

export function serverlessUpdate(
  draft: ServerlessDraft,
  held: HeldServerless,
): AmazonOpenSearchServerlessDestinationUpdate | undefined {
  return groupInput<AmazonOpenSearchServerlessDestinationUpdate>(undefined, {
    ...differing(serverlessMembers(draft, held), held),
    S3Update: s3Update(draft.S3Configuration, held.S3DestinationDescription),
  });
}
