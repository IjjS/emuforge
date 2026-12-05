import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { NOT_IN_LIST } from './choice-select';
import { useHeldChoice } from './held-choice';
import type { ChoiceSource } from './use-paged-choices';

interface Choice {
  id: string;
  label: string;
}

const start = { id: 'held', label: 'Stored value' };
const listed = { id: 'held', label: 'Listed value' };
const other = { id: 'other', label: 'Other value' };
const endpoint = 'http://127.0.0.1:8306';
const same = (a: Choice, b: Choice) => a.id === b.id;
const signal = new AbortController().signal;

function sourceWith(...choices: Choice[]) {
  const source: ChoiceSource<Choice> = {
    key: ['test', 'choices'],
    operation: 'ListChoices',
    endpoint,
    read: vi.fn<ChoiceSource<Choice>['read']>().mockResolvedValue({ items: choices }),
    optionOf: ({ id, label }) => ({ value: id, label, description: `Listed as ${label}` }),
  };
  return source;
}

it('shows the listing’s own option when the starting value is found on a later page', async () => {
  const source = sourceWith(listed);
  vi.mocked(source.read).mockResolvedValueOnce({ items: [other], next: 'more' });
  const { result } = renderHook(() => useHeldChoice(source, start, start, same));
  const first = await act(() => result.current.read(endpoint, '', undefined, signal));
  expect(first.items).toStrictEqual([other]);
  expect(result.current.optionOf(start)).toStrictEqual(source.optionOf(start));
  const { readNext } = first;
  if (readNext === undefined) throw new Error('Expected the next page');
  const next = await act(() => readNext(signal));
  expect(next).toStrictEqual({ items: [listed] });
  expect(source.read).toHaveBeenLastCalledWith(endpoint, '', 'more', signal);
  expect(result.current.optionOf(start)).toStrictEqual(source.optionOf(listed));
});

it('holds a missing start until another choice is made, then uses the option found on a fresh read', async () => {
  const source = sourceWith(other);
  const { result, rerender } = renderHook(
    ({ value }: { value: Choice | undefined }) => useHeldChoice(source, start, value, same),
    { initialProps: { value: start } },
  );
  const first = await act(() => result.current.read(endpoint, '', undefined, signal));
  expect(first).toStrictEqual({ items: [other] });
  expect(result.current.optionOf(start)).toStrictEqual({ ...source.optionOf(start), description: NOT_IN_LIST });
  rerender({ value: other });
  expect(result.current.optionOf(other)).toStrictEqual(source.optionOf(other));
  expect(result.current.optionOf(start)).toStrictEqual(source.optionOf(start));

  vi.mocked(source.read).mockResolvedValueOnce({ items: [other, listed] });
  await act(() => result.current.read(endpoint, '', undefined, signal));
  rerender({ value: listed });
  expect(result.current.optionOf(listed)).toStrictEqual(source.optionOf(listed));
});

it('uses the original source when there is no starting choice', () => {
  const source = sourceWith(other);
  const { result } = renderHook(() => useHeldChoice(source, undefined, other, same));
  expect(result.current).toBe(source);
});
