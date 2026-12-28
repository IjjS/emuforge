import { describe, expect, it } from 'vitest';

import { matchesPattern, patternFault, patternParams } from '../../screen-paths';
import {
  editPath,
  editPattern,
  identityFrom,
  itemPath,
  itemPattern,
  listPath,
  NAMED_QUERIES_PATH,
  newPath,
  newPattern,
  PREPARED_STATEMENTS_PATH,
  QUERY_EXECUTIONS_PATH,
  withWorkGroup,
  WORK_GROUPS_PATH,
  workGroupFrom,
} from './paths';

const ENTRIES = [QUERY_EXECUTIONS_PATH, WORK_GROUPS_PATH, NAMED_QUERIES_PATH, PREPARED_STATEMENTS_PATH] as const;
const NAMES = [
  'orders',
  'Orders',
  '.',
  '..',
  '...',
  'a:b@c',
  'v',
  'vv1',
  'new',
  'edit',
  'item',
  'two  words ',
  'a/b?c#d%2E',
];

/** The address a browser keeps once it has resolved one. */
const resolved = (address: string) => new URL(address, 'http://127.0.0.1');

describe.each(ENTRIES)('the addresses below %s', (entry) => {
  it('are well formed patterns', () => {
    for (const pattern of [entry, newPattern(entry), itemPattern(entry), editPattern(entry)]) {
      expect(patternFault(pattern)).toBeUndefined();
    }
  });

  it.each(NAMES)('lead to %j in its group and back', (name) => {
    for (const [write, pattern] of [
      [itemPath, itemPattern(entry)],
      [editPath, editPattern(entry)],
    ] as const) {
      const { pathname, searchParams } = resolved(write(entry, name, name));
      expect(matchesPattern(pattern, pathname)).toBe(true);
      expect(identityFrom(patternParams(pattern, pathname) ?? {})).toBe(name);
      expect(workGroupFrom(searchParams)).toBe(name);
      expect([...searchParams.keys()]).toEqual(['workGroup']);
      expect(matchesPattern(newPattern(entry), pathname)).toBe(false);
    }
    for (const write of [listPath, newPath]) {
      expect(workGroupFrom(resolved(write(entry, name)).searchParams)).toBe(name);
    }
  });

  it('name no group unless given one', () => {
    expect([listPath(entry), newPath(entry), itemPath(entry, 'x'), editPath(entry, 'x')]).toEqual([
      entry,
      `${entry}/new`,
      `${entry}/item/vx`,
      `${entry}/item/vx/edit`,
    ]);
    expect(workGroupFrom(new URLSearchParams())).toBeUndefined();
  });

  it.each(['orders', 'v', '%2E', 'V1'])('refuse the segment %j', (segment) => {
    const params = patternParams(itemPattern(entry), `${entry}/item/${segment}`);
    expect(identityFrom(params ?? {})).toBeUndefined();
  });

  it('refuse a segment that is not percent-encoding', () => {
    expect(patternParams(itemPattern(entry), `${entry}/item/v%E0%A4%A`)).toBeUndefined();
  });
});

it('keeps an empty group apart from none and the rest of the query on a move', () => {
  expect(workGroupFrom(new URLSearchParams('?workGroup='))).toBe('');
  expect(withWorkGroup(new URLSearchParams('?a=1&workGroup=one'), '..')).toBe('?a=1&workGroup=..');
});
