import { listDataCatalogs, type ListedDataCatalog } from '../shared/catalogs';
import { findOnPages } from '../shared/pages';

/** Whether an execution in `catalog` reads back as `returned`. The emulator returns every catalog in lower case. */
export const isReturnedAs = (catalog: ListedDataCatalog, returned: string) =>
  catalog.CatalogName.toLowerCase() === returned.toLowerCase();

/** The one catalog that `returned` can stand for. `undefined` for none, and for more than one. */
export async function findReturnedCatalog(
  endpoint: string,
  returned: string,
  signal: AbortSignal,
): Promise<ListedDataCatalog | undefined> {
  const found: ListedDataCatalog[] = [];
  await findOnPages(
    (token) => listDataCatalogs(endpoint, { token }, signal),
    (catalog) => {
      if (isReturnedAs(catalog, returned)) found.push(catalog);
      return found.length > 1;
    },
  );
  return found.length === 1 ? found[0] : undefined;
}
