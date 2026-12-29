import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { optional } from '../../../../components/choice-select';
import { catalogArnChoices } from '../../choices/catalog/glue';
import { warehouseBucketChoices } from '../../choices/common/sources';
import { partOf, type GroupProps } from '../common/contract';
import { BooleanField, TextField } from '../common/controls';
import { useFields } from '../common/fields-context';
import { OptionalSection } from '../common/form-fields';
import { BufferingFields, LoggingFields, RetryFields } from '../common/group-fields';
import { BUFFERING_LIMITS } from '../common/groups';
import { HeldField, RoleField } from '../common/held-field';
import { ProcessingFields } from '../common/processing-fields';
import { S3Fields } from '../common/s3-fields';
import { WAREHOUSE_GUIDANCE, withCatalog, withTableCreation, type IcebergDraft } from './iceberg';
import { TablesFields } from './table-fields';

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <SpaceBetween size="m">
      <Header variant="h3" {...optional({ description })}>
        {title}
      </Header>
      {children}
    </SpaceBetween>
  );
}

/** What the stream holds. The emulator refuses to switch it off and ignores a request to switch it on. */
function HeldAppendOnly({ held }: { held: boolean | undefined }) {
  return (
    <div>
      <KeyValuePairs
        items={[{ label: 'Append only', value: held === undefined ? 'Not specified' : held ? 'On' : 'Off' }]}
      />
      <Box color="text-body-secondary" fontSize="body-s">
        It is chosen when the stream is created and cannot be changed.
      </Box>
    </div>
  );
}

/** An Iceberg destination. `creating` offers the append mode, which an edit only shows. */
export function IcebergFields({
  path,
  start,
  draft,
  onChange,
  creating,
}: GroupProps<IcebergDraft> & { creating: boolean }) {
  const { connection } = useFields();
  const { CatalogARN, WarehouseLocation } = draft.CatalogConfiguration;
  const catalog = `${path}.CatalogConfiguration`;
  const handleCatalog = partOf(onChange, 'CatalogConfiguration');
  const handleWarehouse = partOf(handleCatalog, 'WarehouseLocation');
  const processing = `${path}.ProcessingConfiguration`;
  const delivery = ['BufferingHints', 'RetryOptions', 'CloudWatchLoggingOptions'].map((member) => `${path}.${member}`);
  return (
    <SpaceBetween size="l">
      <Section title="Catalog">
        <RoleField
          path={`${path}.RoleARN`}
          label="Destination role"
          description="The role for calling Glue and writing to the Iceberg tables."
          start={start.RoleARN}
          value={draft.RoleARN}
          onChange={(RoleARN) => onChange((latest) => ({ ...latest, RoleARN }))}
        />
        <HeldField
          path={`${catalog}.CatalogARN`}
          label="Glue catalog - optional"
          things="catalogs"
          constraint="Without a catalog, databases are read from the default one."
          source={catalogArnChoices(connection.engineOrigin)}
          start={start.CatalogConfiguration.CatalogARN}
          value={CatalogARN}
          optional
          onChange={(arn) => onChange((latest) => withCatalog(latest, arn))}
        />
        <HeldField
          path={`${catalog}.WarehouseLocation`}
          label="Warehouse bucket - optional"
          things="buckets"
          source={warehouseBucketChoices(connection.engineOrigin)}
          start={start.CatalogConfiguration.WarehouseLocation.bucket}
          value={WarehouseLocation.bucket}
          optional
          onChange={(bucket) => handleWarehouse((latest) => ({ ...latest, bucket }))}
        />
        <TextField
          path={`${catalog}.WarehouseLocation.path`}
          label="Warehouse path - optional"
          constraint={WAREHOUSE_GUIDANCE}
          value={WarehouseLocation.path}
          onChange={(next) => handleWarehouse((latest) => ({ ...latest, path: next }))}
        />
      </Section>
      <Section title="Tables">
        {creating ? (
          <BooleanField
            path={`${path}.AppendOnly`}
            label="Append only - optional"
            on="Asks for inserts alone, without updates and deletes."
            off="Asks for inserts, updates and deletes."
            start={start.AppendOnly}
            value={draft.AppendOnly}
            onChange={(AppendOnly) => onChange((latest) => ({ ...latest, AppendOnly }))}
          />
        ) : (
          <HeldAppendOnly held={start.AppendOnly} />
        )}
        <BooleanField
          path={`${path}.SchemaEvolutionConfiguration.Enabled`}
          label="Schema evolution - optional"
          on="Asks for table schemas to change with the records."
          off="Asks for table schemas to stay as they are."
          start={start.SchemaEvolutionConfiguration.Enabled}
          value={draft.SchemaEvolutionConfiguration.Enabled}
          onChange={(Enabled) => onChange((latest) => ({ ...latest, SchemaEvolutionConfiguration: { Enabled } }))}
        />
        <BooleanField
          path={`${path}.TableCreationConfiguration.Enabled`}
          label="Table creation - optional"
          on="Asks for missing tables to be created, and lets you name a new one below."
          off="Asks for existing tables alone."
          start={start.TableCreationConfiguration.Enabled}
          value={draft.TableCreationConfiguration.Enabled}
          onChange={(Enabled) => onChange((latest) => withTableCreation(latest, Enabled))}
        />
        <TablesFields
          path={`${path}.DestinationTableConfigurationList`}
          catalog={CatalogARN}
          creation={draft.TableCreationConfiguration.Enabled === true}
          tables={draft.DestinationTableConfigurationList}
          onChange={partOf(onChange, 'DestinationTableConfigurationList')}
        />
        <OptionalSection
          header="Record processing - optional"
          paths={[processing]}
          defaultExpanded={start.ProcessingConfiguration.Processors.length > 0}
        >
          <ProcessingFields
            path={processing}
            start={start.ProcessingConfiguration}
            draft={draft.ProcessingConfiguration}
            onChange={partOf(onChange, 'ProcessingConfiguration')}
          />
        </OptionalSection>
      </Section>
      <Section
        title="S3 location"
        description="The bucket for records that fail delivery to the tables. Its IAM role is for writing to this bucket."
      >
        <S3Fields
          path={`${path}.S3Configuration`}
          title="S3 location"
          start={start.S3Configuration}
          draft={draft.S3Configuration}
          onChange={partOf(onChange, 'S3Configuration')}
        />
      </Section>
      <Section title="Delivery to Iceberg" description="These settings are apart from those of the S3 location.">
        <OptionalSection
          header="Delivery buffering, retry and logging - optional"
          paths={delivery}
          defaultExpanded={start.RoleARN !== undefined}
        >
          <div role="group" aria-label="Delivery">
            <SpaceBetween size="m">
              <BufferingFields
                path={`${path}.BufferingHints`}
                start={start.BufferingHints}
                draft={draft.BufferingHints}
                onChange={partOf(onChange, 'BufferingHints')}
                limits={BUFFERING_LIMITS.iceberg}
              />
              <RetryFields
                path={`${path}.RetryOptions`}
                start={start.RetryOptions}
                draft={draft.RetryOptions}
                onChange={partOf(onChange, 'RetryOptions')}
              />
              <LoggingFields
                path={`${path}.CloudWatchLoggingOptions`}
                start={start.CloudWatchLoggingOptions}
                draft={draft.CloudWatchLoggingOptions}
                onChange={partOf(onChange, 'CloudWatchLoggingOptions')}
              />
            </SpaceBetween>
          </div>
        </OptionalSection>
      </Section>
    </SpaceBetween>
  );
}
