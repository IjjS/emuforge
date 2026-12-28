export const NAMED_QUERIES_TITLE = 'Named queries';
export const CREATE_NAMED_QUERY_TITLE = 'Create named query';
export const EDIT_NAMED_QUERY_TITLE = 'Edit named query';

/** The word of the notice on every page of named queries. */
export const NAMED_QUERIES = 'named queries';

/** What a query's page is titled by once it is read. The frame makes white space in it visible. */
export const namedQueryTitle = (id: string, name: string | undefined) => name || id;
