import SpaceBetween from '@cloudscape-design/components/space-between';

import { catalogIdChoices, databaseChoices, tableChoices, tableVersionChoices } from '../../choices/catalog/glue';
import { schemaRegionChoices } from '../../choices/common/sources';
import type { Change, GroupProps } from '../common/contract';
import type { Dependent } from '../common/dependent';
import { useFields } from '../common/fields-context';
import { DependentField, HeldField, RoleField } from '../common/held-field';
import { catalogName, followSchema, type SchemaDraft } from './schema';

export function SchemaFields({ path, start, draft, onChange }: GroupProps<SchemaDraft>) {
  const { connection } = useFields();
  const { engineOrigin } = connection;
  const catalogId = draft.CatalogId;
  const database = draft.DatabaseName.value;
  const table = draft.TableName.value;
  // A pick and a settled check both move the levels below.
  const level =
    (key: 'DatabaseName' | 'TableName' | 'VersionId'): Change<Dependent> =>
    (update) =>
      onChange((latest) => followSchema({ ...latest, [key]: update(latest[key]) }, start));
  return (
    <div role="group" aria-label="Schema">
      <SpaceBetween size="m">
        <HeldField
          path={`${path}.CatalogId`}
          label="Glue catalog"
          description="Without one, databases are read from the default catalog."
          things="catalogs"
          source={catalogIdChoices(engineOrigin)}
          start={start.CatalogId}
          value={catalogId}
          optional
          onChange={(CatalogId) => onChange((latest) => followSchema({ ...latest, CatalogId }, start))}
        />
        <DependentField
          path={`${path}.DatabaseName`}
          label="Glue database"
          things="databases"
          noun="a database"
          source={databaseChoices(engineOrigin, { catalogId })}
          parent={{ noun: 'a catalog', value: catalogName(catalogId) }}
          start={start.DatabaseName}
          value={draft.DatabaseName}
          onChange={level('DatabaseName')}
        />
        <DependentField
          path={`${path}.TableName`}
          label="Glue table"
          things="tables"
          noun="a table"
          source={tableChoices(engineOrigin, { catalogId, database })}
          parent={{ noun: 'a database', value: database }}
          start={start.TableName}
          value={draft.TableName}
          onChange={level('TableName')}
        />
        <DependentField
          path={`${path}.VersionId`}
          label="Table version"
          things="table versions"
          noun="a table version"
          source={tableVersionChoices(engineOrigin, { catalogId, database, table })}
          parent={{ noun: 'a table', value: table }}
          start={start.VersionId}
          value={draft.VersionId}
          optional
          onChange={level('VersionId')}
        />
        <HeldField
          path={`${path}.Region`}
          label="Schema Region"
          description="Sent with the schema. It does not change where Studio reads the choices."
          things="Regions"
          source={schemaRegionChoices(engineOrigin)}
          start={start.Region}
          value={draft.Region}
          optional
          onChange={(Region) => onChange((latest) => ({ ...latest, Region }))}
        />
        <RoleField
          path={`${path}.RoleARN`}
          label="Schema access role"
          start={start.RoleARN}
          value={draft.RoleARN}
          onChange={(RoleARN) => onChange((latest) => ({ ...latest, RoleARN }))}
        />
      </SpaceBetween>
    </div>
  );
}
