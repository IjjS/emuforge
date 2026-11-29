import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import type { SchemaAttribute } from './pool-api';
import { deleteUserAttributes, updateUserAttributes } from './user-api';
import { isEditableAttribute, planAttributeSave, saveAttributes, withoutRemoved } from './user-attributes';

vi.mock('./user-api', async (load) => ({
  ...(await load<typeof import('./user-api')>()),
  deleteUserAttributes: vi.fn(),
  updateUserAttributes: vi.fn(),
}));

const remove = vi.mocked(deleteUserAttributes);
const update = vi.mocked(updateUserAttributes);
const endpoint = 'http://127.0.0.1:9714';
const POOL = 'us-east-1_abc123';
const signal = () => new AbortController().signal;
const schema: SchemaAttribute[] = [
  { name: 'sub', mutable: false, required: true },
  { name: 'email', mutable: true },
  { name: 'email_verified', mutable: true },
  { name: 'name', mutable: true },
  { name: 'nickname', mutable: true },
  { name: 'family_name', mutable: true },
  { name: 'birthdate', mutable: false },
];
const opened = [
  { name: 'sub', value: 'abc' },
  { name: 'email', value: 'a@example.com' },
  { name: 'email_verified', value: 'true' },
  { name: 'name', value: 'A' },
  { name: 'nickname', value: 'n' },
  { name: 'birthdate', value: '2000-01-01' },
];
const rowsAsOpened = [
  { attribute: 'email', value: 'a@example.com' },
  { attribute: 'email_verified', value: 'true' },
  { attribute: 'name', value: 'A' },
  { attribute: 'nickname', value: 'n' },
];

beforeEach(() => {
  remove.mockReset().mockResolvedValue(undefined);
  update.mockReset().mockResolvedValue(undefined);
});

describe('what a save sends', () => {
  it('sends nothing for rows left as they were', () => {
    expect(planAttributeSave(opened, rowsAsOpened, schema)).toEqual({ remove: [], update: [] });
  });

  it('removes the names whose rows are gone, and updates what was added or changed', () => {
    const rows = [
      { attribute: 'email', value: 'a@example.com' },
      { attribute: 'email_verified', value: 'true' },
      { attribute: 'name', value: 'B' },
      { attribute: 'family_name', value: 'C' },
    ];
    expect(planAttributeSave(opened, rows, schema)).toEqual({
      remove: ['nickname'],
      update: [
        { name: 'name', value: 'B' },
        { name: 'family_name', value: 'C' },
      ],
    });
  });

  it('never has `sub` or an attribute that is not mutable in either, whatever the rows hold', () => {
    const rows = [
      ...rowsAsOpened,
      { attribute: 'sub', value: 'other' },
      { attribute: 'birthdate', value: '1999-01-01' },
    ];
    expect(planAttributeSave(opened, rows, schema)).toEqual({ remove: [], update: [] });
    expect(planAttributeSave(opened, [], schema).remove).toEqual(['email', 'email_verified', 'name', 'nickname']);
  });

  it('ignores a row with neither an attribute nor a value', () => {
    expect(planAttributeSave(opened, [...rowsAsOpened, { attribute: '', value: '' }], schema)).toEqual({
      remove: [],
      update: [],
    });
  });

  it('holds `sub` and an attribute outside the schema as not editable', () => {
    expect(isEditableAttribute('sub', schema)).toBe(false);
    expect(isEditableAttribute('birthdate', schema)).toBe(false);
    expect(isEditableAttribute('custom:x', schema)).toBe(false);
    expect(isEditableAttribute('name', schema)).toBe(true);
  });
});

describe('the two calls', () => {
  const plan = { remove: ['nickname'], update: [{ name: 'name', value: 'B' }] };

  it('removes first, then updates', async () => {
    const order: string[] = [];
    remove.mockImplementation(() => Promise.resolve().then(() => void order.push('remove')));
    update.mockImplementation(() => Promise.resolve().then(() => void order.push('update')));
    await expect(saveAttributes(endpoint, POOL, 'carol', plan, signal())).resolves.toEqual({ kind: 'saved' });
    expect(order).toEqual(['remove', 'update']);
    expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, POOL, 'carol', ['nickname'], expect.any(AbortSignal));
    expect(update).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      POOL,
      'carol',
      [{ name: 'name', value: 'B' }],
      expect.any(AbortSignal),
    );
  });

  it('does not send a call with nothing to send', async () => {
    await saveAttributes(endpoint, POOL, 'carol', { remove: [], update: plan.update }, signal());
    expect(remove).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledOnce();
    update.mockClear();
    await saveAttributes(endpoint, POOL, 'carol', { remove: ['nickname'], update: [] }, signal());
    expect(remove).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
  });

  it('does not send the update when the removal is refused', async () => {
    const failure: RequestFailure = { kind: 'other', operation: 'AdminDeleteUserAttributes', code: 'X', message: 'no' };
    remove.mockRejectedValueOnce(new RequestError(failure));
    await expect(saveAttributes(endpoint, POOL, 'carol', plan, signal())).resolves.toEqual({
      kind: 'refused',
      failure,
      removed: false,
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('says the removals were made when the update is refused', async () => {
    const failure: RequestFailure = { kind: 'other', operation: 'AdminUpdateUserAttributes', code: 'X', message: 'no' };
    update.mockRejectedValueOnce(new RequestError(failure));
    await expect(saveAttributes(endpoint, POOL, 'carol', plan, signal())).resolves.toEqual({
      kind: 'refused',
      failure,
      removed: true,
    });
  });

  it('says no removal was made when the only call, the update, is refused', async () => {
    const failure: RequestFailure = { kind: 'not-implemented', operation: 'AdminUpdateUserAttributes' };
    update.mockRejectedValueOnce(new RequestError(failure));
    await expect(
      saveAttributes(endpoint, POOL, 'carol', { remove: [], update: plan.update }, signal()),
    ).resolves.toEqual({ kind: 'refused', failure, removed: false });
  });
});

it('counts a second save from the attributes opened with less the names removed', () => {
  const rows = [
    { attribute: 'email', value: 'a@example.com' },
    { attribute: 'email_verified', value: 'true' },
    { attribute: 'name', value: 'B' },
    { attribute: 'family_name', value: 'C' },
  ];
  const first = planAttributeSave(opened, rows, schema);
  expect(first.remove).toEqual(['nickname']);
  const second = planAttributeSave(withoutRemoved(opened, first.remove), rows, schema);
  expect(second.remove).toEqual([]);
  expect(second.update).toEqual(first.update);
});
