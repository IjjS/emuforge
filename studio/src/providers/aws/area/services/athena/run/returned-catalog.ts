import { LIST_DATA_CATALOGS, listDataCatalogs, type ListedDataCatalog } from '../shared/catalogs';
import { findOnPages } from '../shared/pages';

/** Whether an execution in `catalog` reads back as `returned`. The emulator returns every catalog in lower case. */
export const isReturnedAs = (catalog: ListedDataCatalog, returned: string) =>
  catalog.CatalogName.toLowerCase() === returned.toLowerCase();

/**
 * The listed catalogs that `returned` can stand for: none, the one, or the first two of several. One that is spelled
 * exactly so is no better than the others, since the read says nothing of the original case.
 */
export async function findReturnedCatalogs(
  endpoint: string,
  returned: string,
  signal: AbortSignal,
): Promise<ListedDataCatalog[]> {
  const found: ListedDataCatalog[] = [];
  await findOnPages(
    (token) => listDataCatalogs(endpoint, { token }, signal),
    (catalog) => {
      if (isReturnedAs(catalog, returned)) found.push(catalog);
      return found.length > 1;
    },
    LIST_DATA_CATALOGS,
  );
  return found;
}
