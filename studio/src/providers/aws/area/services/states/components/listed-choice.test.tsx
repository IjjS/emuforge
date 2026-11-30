import { renderHook, act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ChoiceSource } from '../../../components/use-paged-choices';
import { useListedChoice } from './listed-choice';

// "Not in the emulator's list" (requirement S4): a chosen value that a whole read of the list lacks is marked.

interface Item {
  id: string;
  tag?: string;
}

const NOT_LISTED = "Not in the emulator's list";

type Page = Awaited<ReturnType<ChoiceSource<Item>['read']>>;

function sourceOf(first: () => Page): ChoiceSource<Item> {
  return {
    key: ['test'],
    endpoint: 'http://127.0.0.1:1',
    operation: 'List',
    read: () => Promise.resolve(first()),
    optionOf: (item) => ({
      value: item.id,
      label: item.id,
      description: `desc ${item.id}`,
      ...(item.tag === undefined ? {} : { tags: [item.tag] }),
    }),
  };
}

const signal = () => new AbortController().signal;

describe('a chosen option the list lacks', () => {
  it('keeps its own description while no read has reached the list’s end', () => {
    const source = sourceOf(() => ({ items: [] }));
    const { result } = renderHook(() => useListedChoice(source, { id: 'a' }));
    expect(result.current.missing).toBe(false);
    expect(result.current.source.optionOf({ id: 'a' }).description).toBe('desc a');
  });

  it('is described "Not in the emulator\'s list" once a whole read lacks it, its tags dropped', async () => {
    const source = sourceOf(() => ({ items: [{ id: 'b' }] }));
    const chosen = { id: 'a', tag: 'Trusts' };
    const { result } = renderHook(() => useListedChoice(source, chosen));
    await act(async () => {
      await result.current.source.read('e', '', undefined, signal());
    });
    expect(result.current.missing).toBe(true);
    const option = result.current.source.optionOf(chosen);
    expect(option.description).toBe(NOT_LISTED);
    expect(option.tags).toBeUndefined();
    expect(result.current.source.optionOf({ id: 'b' }).description).toBe('desc b');
  });

  it('is not marked when the read holds it', async () => {
    const source = sourceOf(() => ({ items: [{ id: 'a' }, { id: 'b' }] }));
    const { result } = renderHook(() => useListedChoice(source, { id: 'a' }));
    await act(async () => {
      await result.current.source.read('e', '', undefined, signal());
    });
    expect(result.current.missing).toBe(false);
    expect(result.current.source.optionOf({ id: 'a' }).description).toBe('desc a');
  });

  it('waits for the last page: not marked while a next page may hold it, marked when the end lacks it', async () => {
    const source = sourceOf(() => ({
      items: [{ id: 'b' }],
      next: 'n',
      readNext: () => Promise.resolve({ items: [{ id: 'c' }] }),
    }));
    const { result } = renderHook(() => useListedChoice(source, { id: 'a' }));
    let page: Page | undefined;
    await act(async () => {
      page = await result.current.source.read('e', '', undefined, signal());
    });
    expect(result.current.missing).toBe(false);
    await act(async () => {
      await page?.readNext?.(signal());
    });
    expect(result.current.missing).toBe(true);
  });

  it('is not marked when a later page holds it', async () => {
    const source = sourceOf(() => ({
      items: [{ id: 'b' }],
      next: 'n',
      readNext: () => Promise.resolve({ items: [{ id: 'a' }] }),
    }));
    const { result } = renderHook(() => useListedChoice(source, { id: 'a' }));
    let page: Page | undefined;
    await act(async () => {
      page = await result.current.source.read('e', '', undefined, signal());
    });
    await act(async () => {
      await page?.readNext?.(signal());
    });
    expect(result.current.missing).toBe(false);
  });

  it('forgets an earlier read when a read starts from the first page again', async () => {
    let items = [{ id: 'a' }];
    const source = sourceOf(() => ({ items }));
    const { result } = renderHook(() => useListedChoice(source, { id: 'a' }));
    await act(async () => {
      await result.current.source.read('e', '', undefined, signal());
    });
    expect(result.current.missing).toBe(false);
    items = [{ id: 'z' }];
    await act(async () => {
      await result.current.source.read('e', '', undefined, signal());
    });
    expect(result.current.missing).toBe(true);
  });
});
