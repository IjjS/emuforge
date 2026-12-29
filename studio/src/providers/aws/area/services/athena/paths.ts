import type { ScreenParams } from '../../screens';

export const ATHENA_PATH = '/aws/athena';
export const QUERY_EXECUTIONS_PATH = `${ATHENA_PATH}/query-executions`;
export const WORK_GROUPS_PATH = `${ATHENA_PATH}/work-groups`;
export const NAMED_QUERIES_PATH = `${ATHENA_PATH}/named-queries`;
export const PREPARED_STATEMENTS_PATH = `${ATHENA_PATH}/prepared-statements`;

/** An entry of Athena with screens. Each has the same addresses below its list. */
export type AthenaEntryPath =
  typeof QUERY_EXECUTIONS_PATH | typeof WORK_GROUPS_PATH | typeof NAMED_QUERIES_PATH | typeof PREPARED_STATEMENTS_PATH;

/** The patterns `screens.ts` registers for an entry, beside the entry's own path. */
export const newPattern = (entry: AthenaEntryPath) => `${entry}/new`;
export const itemPattern = (entry: AthenaEntryPath) => `${entry}/item/{id}`;
export const editPattern = (entry: AthenaEntryPath) => `${itemPattern(entry)}/edit`;

const SCOPE = 'workGroup';

function scoped(path: string, workGroup: string | undefined): string {
  return workGroup === undefined ? path : `${path}?${new URLSearchParams({ [SCOPE]: workGroup }).toString()}`;
}

/** Stands before every identity in its segment, so `.` and `..` are ordinary text to the browser. */
const IDENTITY_PREFIX = 'v';

export const listPath = (entry: AthenaEntryPath, workGroup?: string) => scoped(entry, workGroup);

export const newPath = (entry: AthenaEntryPath, workGroup?: string) => scoped(newPattern(entry), workGroup);

export function itemPath(entry: AthenaEntryPath, id: string, workGroup?: string): string {
  return scoped(`${entry}/item/${IDENTITY_PREFIX}${encodeURIComponent(id)}`, workGroup);
}

export function editPath(entry: AthenaEntryPath, id: string, workGroup?: string): string {
  return scoped(`${itemPath(entry, id)}/edit`, workGroup);
}

/** The exact identity in an address's `{id}`, or `undefined` when no path above wrote the segment. */
export function identityFrom({ id = '' }: ScreenParams): string | undefined {
  return id.startsWith(IDENTITY_PREFIX) && id.length > IDENTITY_PREFIX.length
    ? id.slice(IDENTITY_PREFIX.length)
    : undefined;
}

/** The work group an address names. An empty one is still named, and is no group. `undefined` when it names none. */
export function workGroupFrom(query: URLSearchParams): string | undefined {
  return query.get(SCOPE) ?? undefined;
}

/** The query of an address moved to another work group, its other parts kept. */
export function withWorkGroup(query: URLSearchParams, workGroup: string): string {
  const next = new URLSearchParams(query);
  next.set(SCOPE, workGroup);
  return `?${next.toString()}`;
}
