import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ChoiceSource } from '../../../components/use-paged-choices';
import { useStartedChoice } from './started-choice';

const LISTED = ['a', 'b'];

const base: ChoiceSource<string> = {
  key: ['x'],
  endpoint: 'http://127.0.0.1:1',
  operation: 'List',
  filtering: 'sent',
  read: (_endpoint, text) =>
    Promise.resolve({ items: LISTED.filter((item) => item.startsWith(text)), next: undefined }),
  optionOf: (choice) => ({ label: choice }),
};

describe('useStartedChoice', () => {
  it('a typed prefix the start does not match does not make the start "Not in the emulator\'s list"', async () => {
    const { result } = renderHook(() => useStartedChoice(base, 'a', (listed, start) => listed === start));
    await waitFor(() => {
      expect(result.current.value).toBe('a');
    });
    await act(async () => {
      await result.current.source.read('http://127.0.0.1:1', 'b', undefined, new AbortController().signal);
    });
    expect(result.current.missing).toBe(false);
    expect(result.current.source.optionOf('a').description).toBeUndefined();
  });

  it('an unfiltered list that lacks the start marks it as not in the list', async () => {
    const { result } = renderHook(() => useStartedChoice(base, 'z', (listed, start) => listed === start));
    await waitFor(() => {
      expect(result.current.missing).toBe(true);
    });
  });
});
