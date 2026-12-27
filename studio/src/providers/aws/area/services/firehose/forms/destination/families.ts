import type { DeliveryStreamType } from '@aws-sdk/client-firehose';
import type { ComponentType } from 'react';

import { DESTINATION_FAMILIES, type DestinationKind, type DestinationSettings } from '../../requests/readings';
import type { CreateStreamInput, DestinationUpdate } from '../../requests/streams';
import type { FieldErrors, GroupProps } from '../common/contract';
import { httpConfiguration, httpDraft, httpErrors, httpUpdate, losesKey, type HttpDraft } from '../endpoints/http';
import { HttpFields } from '../endpoints/http-fields';
import {
  snowflakeConfiguration,
  snowflakeDraft,
  snowflakeErrors,
  snowflakeUpdate,
  type SnowflakeDraft,
} from '../endpoints/snowflake';
import { SnowflakeFields } from '../endpoints/snowflake-fields';
import { splunkConfiguration, splunkDraft, splunkErrors, splunkUpdate, type SplunkDraft } from '../endpoints/splunk';
import { SplunkFields } from '../endpoints/splunk-fields';
import {
  icebergConfiguration,
  icebergDraft,
  icebergErrors,
  icebergUpdate,
  type IcebergDraft,
} from '../iceberg/iceberg';
import { IcebergFields } from '../iceberg/iceberg-fields';
import {
  extendedS3Configuration,
  extendedS3Draft,
  extendedS3Errors,
  extendedS3Update,
  type ExtendedS3Draft,
} from '../s3/extended-s3';
import { ExtendedS3Fields } from '../s3/extended-s3-fields';
import {
  redshiftConfiguration,
  redshiftDraft,
  redshiftErrors,
  redshiftUpdate,
  type RedshiftDraft,
} from '../search/redshift';
import { RedshiftFields } from '../search/redshift-fields';
import {
  domainConfiguration,
  domainDraft,
  domainErrors,
  domainUpdate,
  serverlessConfiguration,
  serverlessDraft,
  serverlessErrors,
  serverlessUpdate,
  type DomainDraft,
  type ServerlessDraft,
} from '../search/search';
import { ServerlessFields } from '../search/search-fields';
import { takesDestination } from '../sources/sources';
import { ElasticsearchFields, OpenSearchFields } from './domain-destination-fields';

// Every kind of destination with its form, for the create and the edit page. The contract the forms follow is in
// ../common/contract.ts.

export interface DestinationDrafts {
  S3: ExtendedS3Draft;
  Redshift: RedshiftDraft;
  Elasticsearch: DomainDraft;
  OpenSearch: DomainDraft;
  OpenSearchServerless: ServerlessDraft;
  Splunk: SplunkDraft;
  HttpEndpoint: HttpDraft;
  Snowflake: SnowflakeDraft;
  Iceberg: IcebergDraft;
}

/** `creating` tells a new stream's form from an edit, which some families offer fewer members. */
export type DestinationFieldsProps<Draft> = GroupProps<Draft> & { creating: boolean };

type SettingsByKind = { [Kind in DestinationKind]: Extract<DestinationSettings, { kind: Kind }>['settings'] };
export type SettingsOf<Kind extends DestinationKind> = SettingsByKind[Kind];
type Families = typeof DESTINATION_FAMILIES;
type ConfigurationOf<Kind extends DestinationKind> = CreateStreamInput[Families[Kind]['configuration']];
type UpdateOf<Kind extends DestinationKind> = DestinationUpdate[Families[Kind]['update']];

interface DestinationForm<Kind extends DestinationKind> {
  Fields: ComponentType<DestinationFieldsProps<DestinationDrafts[Kind]>>;
  draft: (held: SettingsOf<Kind> | undefined) => DestinationDrafts[Kind];
  errors: (draft: DestinationDrafts[Kind], start: DestinationDrafts[Kind]) => FieldErrors;
  configuration: (draft: DestinationDrafts[Kind]) => ConfigurationOf<Kind>;
  update: (draft: DestinationDrafts[Kind], held: SettingsOf<Kind>) => UpdateOf<Kind>;
  /** Whether saving the edit takes away a key the stream may have, which the developer confirms first. */
  losesKey?: (draft: DestinationDrafts[Kind], start: DestinationDrafts[Kind]) => boolean;
}

export const DESTINATION_FORMS: { readonly [Kind in DestinationKind]: DestinationForm<Kind> } = {
  S3: {
    Fields: ExtendedS3Fields,
    draft: extendedS3Draft,
    errors: extendedS3Errors,
    configuration: extendedS3Configuration,
    update: extendedS3Update,
  },
  Redshift: {
    Fields: RedshiftFields,
    draft: redshiftDraft,
    errors: redshiftErrors,
    configuration: redshiftConfiguration,
    update: redshiftUpdate,
  },
  Elasticsearch: {
    Fields: ElasticsearchFields,
    draft: domainDraft,
    errors: domainErrors,
    configuration: domainConfiguration,
    update: domainUpdate,
  },
  OpenSearch: {
    Fields: OpenSearchFields,
    draft: domainDraft,
    errors: domainErrors,
    configuration: domainConfiguration,
    update: domainUpdate,
  },
  OpenSearchServerless: {
    Fields: ServerlessFields,
    draft: serverlessDraft,
    errors: serverlessErrors,
    configuration: serverlessConfiguration,
    update: serverlessUpdate,
  },
  Splunk: {
    Fields: SplunkFields,
    draft: splunkDraft,
    errors: splunkErrors,
    configuration: splunkConfiguration,
    update: splunkUpdate,
  },
  HttpEndpoint: {
    Fields: HttpFields,
    draft: httpDraft,
    errors: httpErrors,
    configuration: httpConfiguration,
    update: httpUpdate,
    losesKey,
  },
  Snowflake: {
    Fields: SnowflakeFields,
    draft: snowflakeDraft,
    errors: snowflakeErrors,
    configuration: snowflakeConfiguration,
    update: snowflakeUpdate,
  },
  Iceberg: {
    Fields: IcebergFields,
    draft: icebergDraft,
    errors: icebergErrors,
    configuration: icebergConfiguration,
    update: icebergUpdate,
  },
};

export const DESTINATION_KINDS = Object.keys(DESTINATION_FORMS) as DestinationKind[];

/** Whether a stream of this source can have a destination of this kind. */
export function takesKind(source: DeliveryStreamType | undefined, kind: DestinationKind): boolean {
  return takesDestination(source, DESTINATION_FAMILIES[kind].configuration);
}

/** The create's one destination member. */
export function destinationInput<Kind extends DestinationKind>(
  kind: Kind,
  draft: DestinationDrafts[Kind],
): Partial<CreateStreamInput> {
  return { [DESTINATION_FAMILIES[kind].configuration]: DESTINATION_FORMS[kind].configuration(draft) };
}

/** The edit's one update member with what differs from `held`, or `undefined` when nothing does. */
export function destinationUpdate<Kind extends DestinationKind>(
  kind: Kind,
  draft: DestinationDrafts[Kind],
  held: SettingsOf<Kind>,
): DestinationUpdate | undefined {
  const update = DESTINATION_FORMS[kind].update(draft, held);
  return update === undefined ? undefined : { [DESTINATION_FAMILIES[kind].update]: update };
}
