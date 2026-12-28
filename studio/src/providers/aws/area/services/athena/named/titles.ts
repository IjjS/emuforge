import { nameIdentity } from '../../../components/name-identity';

export const NAMED_QUERIES_TITLE = 'Named queries';
export const CREATE_NAMED_QUERY_TITLE = 'Create named query';
export const EDIT_NAMED_QUERY_TITLE = 'Edit named query';

/** The word of the notice on every page of named queries. */
export const NAMED_QUERIES = 'named queries';

/** The title of a query's page once its name is known. Another query can have the same name, but not the same ID. */
export const namedQueryTitle = (id: string, name: string | undefined) => (name ? nameIdentity(name) : id);
