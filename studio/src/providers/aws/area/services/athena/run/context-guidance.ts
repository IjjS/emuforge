import { nameIdentity } from '../../../components/name-identity';
import type { QueryContextChoice } from '../shared/query-context';

/**
 * Why a query cannot run in its context yet, from what is known of each name. A database is looked for only under a
 * listed catalog, so the catalog comes first.
 *
 * @param owesDatabase a copied query names a database, which has to be found, replaced or cleared
 */
export function contextGuidance(
  { catalog, database }: Pick<QueryContextChoice, 'catalog' | 'database'>,
  owesDatabase: boolean,
): string {
  const shownCatalog = nameIdentity(catalog.value?.CatalogName ?? '');
  if (catalog.state === 'checking') return 'Wait for the check of the data catalog.';
  if (catalog.state === 'failed') {
    return `Could not load data catalogs, so ${owesDatabase ? 'this database' : 'the catalog'} could not be checked.`;
  }
  if (catalog.state === 'missing') {
    return `Data catalog ${shownCatalog} not found. Choose another catalog${owesDatabase ? '' : ' or Not set'}.`;
  }
  if (catalog.state === 'none') return 'Choose a catalog to resolve this database or clear it.';
  if (database.state === 'checking') return 'Wait for the check of the database.';
  if (database.state === 'failed') return 'Could not load databases, so the database could not be checked.';
  if (owesDatabase) return 'Choose another database or catalog, or clear this database.';
  return `Choose a database for ${shownCatalog} or Not set.`;
}
