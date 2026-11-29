// The users' filter (issue 134, design task 2): what S5's attribute and text become as the `Filter` of `ListUsers`.
// The first eight attributes match the beginning of the value (`^=`); status and enabled match exactly (`=`).

export type FilterAttribute =
  | 'username'
  | 'email'
  | 'phone_number'
  | 'name'
  | 'given_name'
  | 'family_name'
  | 'preferred_username'
  | 'sub'
  | 'status'
  | 'enabled';

/** What the developer chose to search: an attribute and a text (or the value of a choice). */
export interface UserFilter {
  attribute: FilterAttribute;
  value: string;
}

/** The attributes that match the beginning of their text, in the order S5 offers them. */
export const TEXT_ATTRIBUTES = [
  'username',
  'email',
  'phone_number',
  'name',
  'given_name',
  'family_name',
  'preferred_username',
  'sub',
] as const satisfies readonly FilterAttribute[];

/** The attribute's name in the API's filter: a user's status is `cognito:user_status`, whether enabled is `status`. */
function apiName(attribute: FilterAttribute): string {
  if (attribute === 'status') return 'cognito:user_status';
  if (attribute === 'enabled') return 'status';
  return attribute;
}

/** The text inside the filter's double quotes: a backslash, then a quote, each written with a backslash before it. */
export function escapeFilterText(text: string): string {
  return text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

/** The filter's text for `ListUsers`; `undefined` for an empty value, which is no filter. */
export function filterExpression(filter: UserFilter | undefined): string | undefined {
  if (filter === undefined || filter.value === '') return undefined;
  const operator = filter.attribute === 'status' || filter.attribute === 'enabled' ? '=' : '^=';
  return `${apiName(filter.attribute)} ${operator} "${escapeFilterText(filter.value)}"`;
}

/** The filter as it is applied: `undefined` when its value is empty. */
export function activeFilter(filter: UserFilter | undefined): UserFilter | undefined {
  return filter === undefined || filter.value === '' ? undefined : filter;
}
