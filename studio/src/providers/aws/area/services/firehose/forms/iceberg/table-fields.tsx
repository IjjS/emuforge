import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { optional } from '../../../../components/choice-select';
import { catalogIdOfArn, columnChoices, databaseChoices, tableChoices } from '../../choices/catalog/glue';
import { partOf, type Change } from '../common/contract';
import { FixedField, TextField } from '../common/controls';
import { useFields } from '../common/fields-context';
import { DependentField } from '../common/held-field';
import type { FixedOption } from '../common/options';
import { movedUp } from '../common/processing';
import { PREFIX_GUIDANCE } from '../common/s3';
import { rowOf, useFocusAfterChange } from '../sources/rows';
import { textGuidance } from '../sources/text-list';
import { TABLES_GUIDANCE } from './iceberg';
import {
  catalogName,
  changeTable,
  COLUMN_LIMITS,
  newColumn,
  TABLE_NAME_GUIDANCE,
  tableDraft,
  typedColumn,
  type ColumnDraft,
  type TableDraft,
  type TableNaming,
} from './tables';

const NAMINGS: readonly FixedOption<TableNaming>[] = [
  { value: 'existing', label: 'Existing table', description: 'Sends the name of a table the database holds.' },
  { value: 'new', label: 'New table', description: 'Sends a name you enter, for a table that does not exist yet.' },
];

/** Columns in order: chosen from an existing table, typed for a new one. */
function ColumnFields({
  path,
  title,
  noun,
  of,
  catalog,
  table,
  columns,
  onChange,
}: {
  path: string;
  title: string;
  noun: string;
  /** The table's name on the page: "table 1". */
  of: string;
  catalog: string | undefined;
  table: TableDraft;
  columns: readonly ColumnDraft[];
  onChange: Change<readonly ColumnDraft[]>;
}) {
  const { connection, pending, bind } = useFields();
  const focusNext = useFocusAfterChange(columns);
  const database = table.DestinationDatabaseName.value;
  const name = table.DestinationTableName.value;
  const source = columnChoices(connection.engineOrigin, { catalogId: catalogIdOfArn(catalog), database, table: name });
  return (
    <div role="group" aria-label={`${title} of ${of}`}>
      <SpaceBetween size="xs">
        <Box variant="awsui-key-label">{title}</Box>
        {columns.map((column, index) => {
          const handleColumn = rowOf(onChange, column.id);
          const change = partOf(handleColumn, 'name');
          const field = { path: `${path}.${String(index)}`, label: `${noun} ${String(index + 1)}` };
          return (
            <SpaceBetween key={column.id} size="xxs">
              {table.naming === 'new' ? (
                <TextField
                  {...field}
                  value={column.name.value ?? ''}
                  onChange={(text) => change(() => typedColumn(text))}
                />
              ) : (
                <DependentField
                  {...field}
                  things="columns"
                  noun="a column"
                  source={source}
                  parent={{ noun: 'a table', value: name }}
                  start={column.start}
                  value={column.name}
                  onChange={change}
                />
              )}
              <Button
                variant="inline-link"
                formAction="none"
                disabled={pending}
                ariaLabel={`Remove ${noun.toLowerCase()} ${String(index + 1)} of ${of}`}
                onClick={() => {
                  focusNext(path);
                  onChange((rows) => rows.filter(({ id }) => id !== column.id));
                }}
              >
                Remove
              </Button>
            </SpaceBetween>
          );
        })}
        <FormField {...optional({ constraintText: table.naming === 'new' ? textGuidance(COLUMN_LIMITS) : undefined })}>
          <Button
            ref={bind(path)}
            formAction="none"
            iconName="add-plus"
            disabled={pending}
            ariaLabel={`Add ${noun.toLowerCase()} to ${of}`}
            onClick={() => {
              focusNext(`${path}.${String(columns.length)}`);
              const row = newColumn();
              onChange((rows) => [...rows, row]);
            }}
          >
            {`Add ${noun.toLowerCase()}`}
          </Button>
        </FormField>
      </SpaceBetween>
    </div>
  );
}

function TableFields({
  path,
  of,
  catalog,
  creation,
  table,
  onChange,
}: {
  path: string;
  of: string;
  catalog: string | undefined;
  creation: boolean;
  table: TableDraft;
  onChange: Change<TableDraft>;
}) {
  const { connection } = useFields();
  const catalogId = catalogIdOfArn(catalog);
  const database = table.DestinationDatabaseName.value;
  const columns = { of, catalog, table };
  return (
    <SpaceBetween size="m">
      <DependentField
        path={`${path}.DestinationDatabaseName`}
        label="Database"
        things="databases"
        noun="a database"
        source={databaseChoices(connection.engineOrigin, { catalogId })}
        parent={{ noun: 'a catalog', value: catalogName(catalog) }}
        start={table.start.DestinationDatabaseName}
        value={table.DestinationDatabaseName}
        onChange={partOf(onChange, 'DestinationDatabaseName')}
      />
      {creation && (
        <FixedField
          path={`${path}.naming`}
          label="Table to use"
          options={NAMINGS}
          start="existing"
          value={table.naming}
          required
          onChange={(naming) => onChange((latest) => ({ ...latest, naming: naming ?? latest.naming }))}
        />
      )}
      {table.naming === 'new' ? (
        <TextField
          path={`${path}.DestinationTableName`}
          label="New table name"
          constraint={TABLE_NAME_GUIDANCE}
          value={table.newName}
          onChange={(newName) => onChange((latest) => ({ ...latest, newName }))}
        />
      ) : (
        <DependentField
          path={`${path}.DestinationTableName`}
          label="Table"
          things="tables"
          noun="a table"
          source={tableChoices(connection.engineOrigin, { catalogId, database })}
          parent={{ noun: 'a database', value: database }}
          start={table.start.DestinationTableName}
          value={table.DestinationTableName}
          onChange={partOf(onChange, 'DestinationTableName')}
        />
      )}
      <ColumnFields
        {...columns}
        path={`${path}.UniqueKeys`}
        title="Unique keys - optional"
        noun="Unique key"
        columns={table.UniqueKeys}
        onChange={partOf(onChange, 'UniqueKeys')}
      />
      <ColumnFields
        {...columns}
        path={`${path}.PartitionSpec.Identity`}
        title="Partition columns - optional"
        noun="Partition column"
        columns={table.Identity}
        onChange={partOf(onChange, 'Identity')}
      />
      <TextField
        path={`${path}.S3ErrorOutputPrefix`}
        label="Error output prefix of this table - optional"
        constraint={PREFIX_GUIDANCE}
        value={table.S3ErrorOutputPrefix}
        onChange={(S3ErrorOutputPrefix) => onChange((latest) => ({ ...latest, S3ErrorOutputPrefix }))}
      />
    </SpaceBetween>
  );
}

/** The tables in the order they are sent. */
export function TablesFields({
  path,
  catalog,
  creation,
  tables,
  onChange,
}: {
  path: string;
  /** The ARN of the destination's catalog. */
  catalog: string | undefined;
  /** Whether the destination may name a table that does not exist yet. */
  creation: boolean;
  tables: readonly TableDraft[];
  onChange: Change<readonly TableDraft[]>;
}) {
  const { errors, pending, bind } = useFields();
  const focusNext = useFocusAfterChange(tables);
  return (
    <SpaceBetween size="m">
      {tables.map((table, index) => {
        const name = `Table ${String(index + 1)}`;
        const of = name.toLowerCase();
        return (
          <div key={table.id} role="group" aria-label={name}>
            <Container
              header={
                <Header
                  variant="h3"
                  actions={
                    <SpaceBetween direction="horizontal" size="xs">
                      {index > 0 && (
                        <Button
                          formAction="none"
                          disabled={pending}
                          ariaLabel={`Move ${of} up`}
                          onClick={() => {
                            focusNext(`${path}.${String(index - 1)}.DestinationDatabaseName`);
                            onChange((rows) => movedUp(rows, table.id));
                          }}
                        >
                          Move up
                        </Button>
                      )}
                      <Button
                        formAction="none"
                        disabled={pending}
                        ariaLabel={`Remove ${of}`}
                        onClick={() => {
                          focusNext(path);
                          onChange((rows) => rows.filter(({ id }) => id !== table.id));
                        }}
                      >
                        Remove
                      </Button>
                    </SpaceBetween>
                  }
                >
                  {name}
                </Header>
              }
            >
              <TableFields
                path={`${path}.${String(index)}`}
                of={of}
                catalog={catalog}
                creation={creation}
                table={table}
                onChange={(update) => onChange((rows) => changeTable(rows, table.id, update, catalog))}
              />
            </Container>
          </div>
        );
      })}
      <FormField constraintText={TABLES_GUIDANCE} {...optional({ errorText: errors[path] })}>
        <Button
          ref={bind(path)}
          formAction="none"
          iconName="add-plus"
          disabled={pending}
          onClick={() => {
            focusNext(`${path}.${String(tables.length)}.DestinationDatabaseName`);
            const table = tableDraft(undefined, catalog);
            onChange((rows) => [...rows, table]);
          }}
        >
          Add table
        </Button>
      </FormField>
    </SpaceBetween>
  );
}
