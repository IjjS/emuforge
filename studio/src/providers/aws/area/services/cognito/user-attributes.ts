import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import type { SchemaAttribute } from './pool-api';
import { deleteUserAttributes, updateUserAttributes } from './user-api';
import type { AttributeRow } from './user-format';
import type { UserAttribute } from './users-api';

// What S7's attribute save sends (issue 134, requirement S7 "Edit attributes"): the names removed and the attributes
// added or changed, counted from the attributes the dialog opened with, and the two calls in their order.

/** What a save sends: `AdminDeleteUserAttributes`' names and `AdminUpdateUserAttributes`' attributes. */
export interface AttributePlan {
  remove: string[];
  update: UserAttribute[];
}

/** Whether the schema lets `name` be changed by a developer: mutable, and never `sub`. */
export function isEditableAttribute(name: string, schema: readonly SchemaAttribute[]): boolean {
  return name !== 'sub' && schema.some((attribute) => attribute.name === name && attribute.mutable === true);
}

/**
 * What a save sends, from the attributes the dialog opened with (`baseline`) and its rows: each editable attribute of
 * the baseline with no row is removed; each row whose value is new or differs is updated; a row left as it was sends
 * nothing; `sub` and an attribute the schema does not mark mutable are in neither.
 */
export function planAttributeSave(
  baseline: readonly UserAttribute[],
  rows: readonly AttributeRow[],
  schema: readonly SchemaAttribute[],
): AttributePlan {
  const named = rows.filter(({ attribute }) => attribute !== '');
  const kept = new Set(named.map(({ attribute }) => attribute));
  const was = new Map(baseline.map(({ name, value }) => [name, value]));
  return {
    remove: baseline.filter(({ name }) => isEditableAttribute(name, schema) && !kept.has(name)).map(({ name }) => name),
    update: named
      .filter(
        ({ attribute, value }) =>
          isEditableAttribute(attribute, schema) && value !== '' && was.get(attribute) !== value,
      )
      .map(({ attribute, value }) => ({ name: attribute, value })),
  };
}

/** The baseline after a save whose removals were made: those names are no longer the user's. */
export function withoutRemoved(baseline: readonly UserAttribute[], removed: readonly string[]): UserAttribute[] {
  return baseline.filter(({ name }) => !removed.includes(name));
}

/** How a save ended: both calls it had to make succeeded, or one was refused (`removed`: the removals were made). */
export type AttributeSave = { kind: 'saved' } | { kind: 'refused'; failure: RequestFailure; removed: boolean };

function refusal(error: unknown, signal: AbortSignal): RequestFailure {
  if (signal.aborted || !(error instanceof RequestError)) throw error;
  return error.failure;
}

/**
 * Makes the calls of `plan` in order, each only when it has something to send: the removals, then the update. The
 * first refused ends the save without the second; an aborted call rejects with the signal's reason.
 */
export async function saveAttributes(
  endpoint: string,
  poolId: string,
  username: string,
  plan: AttributePlan,
  signal: AbortSignal,
): Promise<AttributeSave> {
  const removing = plan.remove.length > 0;
  if (removing) {
    try {
      await deleteUserAttributes(endpoint, poolId, username, plan.remove, signal);
    } catch (error) {
      return { kind: 'refused', failure: refusal(error, signal), removed: false };
    }
  }
  if (plan.update.length > 0) {
    try {
      await updateUserAttributes(endpoint, poolId, username, plan.update, signal);
    } catch (error) {
      return { kind: 'refused', failure: refusal(error, signal), removed: removing };
    }
  }
  return { kind: 'saved' };
}
