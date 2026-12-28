import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import { nameIdentity } from '../../../components/name-identity';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { databaseChoices, dataCatalogChoices } from './choices';
import type { ContextPart, QueryContextChoice } from './query-context';
import { AthenaReadFailure } from './read-failure';
import { useAthenaPage } from './visit';

const UNSET = { fixed: 'Not set', fixedDescription: 'Leave this setting out of the request.' };

/** The source, which says of a starting name that its whole list lacks that it does. */
function holding<T>(source: ChoiceSource<T>, { state, value }: ContextPart<T>): ChoiceSource<T> {
  if (state !== 'missing') return source;
  return {
    ...source,
    optionOf: (choice) => {
      const option = source.optionOf(choice);
      return choice === value ? { ...option, description: NOT_IN_LIST } : option;
    },
  };
}

interface QueryContextFieldsProps {
  context: QueryContextChoice;
  /** Both names are needed, so neither field offers "Not set". */
  required?: boolean;
  /** What the form still asks of the database, shown when the field has no message of its own. */
  databaseError?: string | undefined;
}

/** The data catalog and the database of a query, the second locked until the first is chosen. */
export function QueryContextFields({ context, required = false, databaseError }: QueryContextFieldsProps) {
  const { connection, visit } = useAthenaPage();
  const { catalog, database, chooseCatalog, chooseDatabase } = context;
  const catalogName = catalog.value?.CatalogName;
  const shownCatalog = catalogName === undefined ? '' : nameIdentity(catalogName);
  const unset = required ? {} : UNSET;
  const catalogError = catalog.state === 'missing' ? `Data catalog ${shownCatalog} not found.` : undefined;
  const shownDatabase = nameIdentity(database.value?.Name ?? '');
  let error = databaseError;
  if (database.state === 'cleared') error = `Choose a database for ${shownCatalog}.`;
  // Under a catalog that is missing itself, no list was read that could lack the database.
  else if (database.state === 'missing' && catalog.state === 'listed') {
    error = `Database ${shownDatabase} not found in ${shownCatalog}.`;
  }
  const checking = database.state === 'checking' && database.value !== undefined;

  return (
    <SpaceBetween size="l">
      <SpaceBetween size="s">
        <FormField
          label="Data catalog"
          errorText={catalogError}
          constraintText={catalog.state === 'checking' && `Checking ${shownCatalog}…`}
        >
          <ChoiceSelect
            {...unset}
            source={holding(dataCatalogChoices(visit.endpoint), catalog)}
            connection={connection}
            things="data catalogs"
            none="No data catalogs found."
            placeholder="Choose a data catalog"
            invalid={catalogError !== undefined}
            value={catalog.value}
            onChange={chooseCatalog}
          />
        </FormField>
        {catalog.failure !== undefined && (
          <AthenaReadFailure failure={catalog.failure} things="data catalogs" onRetry={catalog.retry} />
        )}
      </SpaceBetween>
      <SpaceBetween size="s">
        <FormField
          label="Database"
          errorText={error}
          constraintText={
            catalogName === undefined
              ? 'Choose a data catalog first.'
              : checking && `Checking ${shownDatabase} in ${shownCatalog}…`
          }
        >
          <ChoiceSelect
            {...unset}
            source={holding(databaseChoices(visit.endpoint, catalogName), database)}
            connection={connection}
            things="databases"
            none={`No databases found in ${shownCatalog}.`}
            placeholder="Choose a database"
            lockedBy={catalogName === undefined ? 'a data catalog' : undefined}
            invalid={error !== undefined}
            value={database.value}
            onChange={chooseDatabase}
          />
        </FormField>
        {database.failure !== undefined && (
          <AthenaReadFailure failure={database.failure} things="databases" onRetry={database.retry} />
        )}
      </SpaceBetween>
    </SpaceBetween>
  );
}
