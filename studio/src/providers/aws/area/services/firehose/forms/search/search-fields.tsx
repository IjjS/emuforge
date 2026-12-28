import SpaceBetween from '@cloudscape-design/components/space-between';

import { collectionChoices, domainChoices } from '../../choices/catalog/search';
import { partOf, type GroupProps } from '../common/contract';
import { FixedField, TextField } from '../common/controls';
import { useFields } from '../common/fields-context';
import { BufferingFields } from '../common/group-fields';
import { BUFFERING_LIMITS } from '../common/groups';
import { HeldField, RoleField } from '../common/held-field';
import { S3Fields } from '../common/s3-fields';
import { textGuidance } from './delivery';
import { DeliveryOptionFields, FieldSection } from './delivery-fields';
import { DOCUMENT_ID_FORMATS, INDEX_ROTATION_PERIODS, SEARCH_BACKUP_MODES } from './options';
import {
  DOMAIN_ENGINES,
  DOMAIN_GUIDANCE,
  INDEX_LIMITS,
  TYPE_LIMITS,
  withDomain,
  type DomainDraft,
  type DomainFamily,
  type SearchDraft,
  type ServerlessDraft,
} from './search';

/** `creating` offers the backup mode, which only a create takes. */
type SearchFieldsProps<Draft> = GroupProps<Draft> & { creating: boolean };

function RoleAndIndexFields({ path, start, draft, onChange }: GroupProps<SearchDraft>) {
  return (
    <>
      <RoleField
        path={`${path}.RoleARN`}
        start={start.RoleARN}
        value={draft.RoleARN}
        onChange={(RoleARN) => onChange((latest) => ({ ...latest, RoleARN }))}
      />
      <TextField
        path={`${path}.IndexName`}
        label="Index"
        constraint={textGuidance(INDEX_LIMITS)}
        value={draft.IndexName}
        onChange={(IndexName) => onChange((latest) => ({ ...latest, IndexName }))}
      />
    </>
  );
}

function DocumentFields({ path, start, draft, onChange, creating }: SearchFieldsProps<SearchDraft>) {
  const kept = start.S3BackupMode === undefined ? '' : ` This stream keeps ${start.S3BackupMode}.`;
  return (
    <>
      <FieldSection
        header="S3 location for documents"
        description={
          creating
            ? 'Where documents are kept in S3, the ones that could not be indexed or all of them.'
            : `Which documents are kept here is chosen when a stream is created.${kept}`
        }
      >
        {creating && (
          <FixedField
            path={`${path}.S3BackupMode`}
            label="Documents to keep"
            constraint="This cannot be changed after the stream is created."
            options={SEARCH_BACKUP_MODES}
            start={start.S3BackupMode}
            value={draft.S3BackupMode}
            onChange={(S3BackupMode) => onChange((latest) => ({ ...latest, S3BackupMode }))}
          />
        )}
        <S3Fields
          path={`${path}.S3Configuration`}
          title="S3 location for documents"
          start={start.S3Configuration}
          draft={draft.S3Configuration}
          onChange={partOf(onChange, 'S3Configuration')}
        />
      </FieldSection>
      <DeliveryOptionFields
        path={path}
        start={start}
        draft={draft}
        onChange={(update) => onChange((latest) => ({ ...latest, ...update(latest) }))}
        buffering={
          <BufferingFields
            path={`${path}.BufferingHints`}
            start={start.BufferingHints}
            draft={draft.BufferingHints}
            onChange={partOf(onChange, 'BufferingHints')}
            limits={BUFFERING_LIMITS.search}
          />
        }
      />
    </>
  );
}

/** An Elasticsearch or OpenSearch destination. */
export function DomainFields({
  path,
  start,
  draft,
  onChange,
  creating,
  family,
}: SearchFieldsProps<DomainDraft> & { family: DomainFamily }) {
  const { connection } = useFields();
  const engine = DOMAIN_ENGINES[family];
  const shared = {
    path,
    start,
    draft,
    onChange: (update: (latest: SearchDraft) => SearchDraft) =>
      onChange((latest) => ({ ...latest, ...update(latest) })),
  };
  return (
    <SpaceBetween size="l">
      <SpaceBetween size="m">
        <HeldField
          path={`${path}.DomainARN`}
          label={`${engine} domain`}
          things="domains"
          description="Sends the domain's ARN."
          constraint={`${DOMAIN_GUIDANCE} When both are set, they are of the same domain.`}
          source={domainChoices(connection.engineOrigin, engine, 'arn')}
          start={start.DomainARN}
          value={draft.DomainARN}
          // An update cannot take a held value away.
          optional={start.DomainARN === undefined}
          onChange={(value, domain) => onChange((latest) => withDomain(latest, start, 'DomainARN', value, domain))}
        />
        <HeldField
          path={`${path}.ClusterEndpoint`}
          label="Cluster endpoint"
          things="domains"
          description="Sends the domain's HTTPS endpoint. Studio does not connect to it."
          source={domainChoices(connection.engineOrigin, engine, 'endpoint')}
          start={start.ClusterEndpoint}
          value={draft.ClusterEndpoint}
          optional={start.ClusterEndpoint === undefined}
          onChange={(value, domain) =>
            onChange((latest) => withDomain(latest, start, 'ClusterEndpoint', value, domain))
          }
        />
        <RoleAndIndexFields {...shared} />
        <TextField
          path={`${path}.TypeName`}
          label="Type - optional"
          constraint={textGuidance(TYPE_LIMITS)}
          value={draft.TypeName}
          onChange={(TypeName) => onChange((latest) => ({ ...latest, TypeName }))}
        />
        <FixedField
          path={`${path}.IndexRotationPeriod`}
          label="Index rotation"
          options={INDEX_ROTATION_PERIODS}
          start={start.IndexRotationPeriod}
          value={draft.IndexRotationPeriod}
          onChange={(IndexRotationPeriod) => onChange((latest) => ({ ...latest, IndexRotationPeriod }))}
        />
        <FixedField
          path={`${path}.DocumentIdOptions.DefaultDocumentIdFormat`}
          label="Document ID"
          options={DOCUMENT_ID_FORMATS}
          start={start.DefaultDocumentIdFormat}
          value={draft.DefaultDocumentIdFormat}
          onChange={(DefaultDocumentIdFormat) => onChange((latest) => ({ ...latest, DefaultDocumentIdFormat }))}
        />
      </SpaceBetween>
      <DocumentFields {...shared} creating={creating} />
    </SpaceBetween>
  );
}

/** An OpenSearch Serverless destination. */
export function ServerlessFields({ path, start, draft, onChange, creating }: SearchFieldsProps<ServerlessDraft>) {
  const { connection } = useFields();
  const shared = {
    path,
    start,
    draft,
    onChange: (update: (latest: SearchDraft) => SearchDraft) =>
      onChange((latest) => ({ ...latest, ...update(latest) })),
  };
  return (
    <SpaceBetween size="l">
      <SpaceBetween size="m">
        <HeldField
          path={`${path}.CollectionEndpoint`}
          label="Collection"
          things="collections"
          description="Sends the collection's endpoint. Studio does not connect to it."
          source={collectionChoices(connection.engineOrigin)}
          start={start.CollectionEndpoint}
          value={draft.CollectionEndpoint}
          // The API takes a destination without one, and an update cannot take a held one away.
          optional={start.CollectionEndpoint === undefined}
          onChange={(CollectionEndpoint) => onChange((latest) => ({ ...latest, CollectionEndpoint }))}
        />
        <RoleAndIndexFields {...shared} />
      </SpaceBetween>
      <DocumentFields {...shared} creating={creating} />
    </SpaceBetween>
  );
}
