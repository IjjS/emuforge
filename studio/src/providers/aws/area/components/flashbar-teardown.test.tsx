import Flashbar from '@cloudscape-design/components/flashbar';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { cleanupStudioTest } from '../../../../test/setup';

const clocks = ['real', 'held'] as const;
const entryDelay = 115;
type Clock = (typeof clocks)[number];
type Timer = ReturnType<typeof setTimeout>;

function withReplacement(
  clock: Clock,
  verify: (timers: {
    entry: Timer[];
    independent: Timer;
    onIndependentTimeout: () => void;
    cancelled: unknown[];
  }) => void,
): void {
  if (clock === 'held') vi.useFakeTimers();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const clearTimer = globalThis.clearTimeout;
  const schedule = vi.spyOn(globalThis, 'setTimeout');
  const cancel = vi.spyOn(globalThis, 'clearTimeout');
  try {
    const flash = (id: string, content: string) => <Flashbar items={[{ id, content, type: 'success' }]} />;
    const view = render(flash('first', 'First result'));
    const wrapper = createWrapper(view.container);
    const first = wrapper.findFlashbar();
    expect(first?.findItemById('first')?.findContent()?.getElement()).toHaveTextContent('First result');

    view.rerender(flash('replacement', 'Replacement result'));
    const replacement = wrapper.findFlashbar();
    expect(replacement?.getElement()).toBe(first?.getElement());
    expect(replacement?.findItemById('replacement')?.findContent()?.getElement()).toHaveTextContent(
      'Replacement result',
    );
    const onIndependentTimeout = vi.fn<() => void>();
    const independent = setTimeout(() => onIndependentTimeout(), entryDelay);

    // The exit timer can have the same delay. Identify the entry callback by the state it sets.
    const entry = schedule.mock.calls.flatMap(([callback, delay], index) => {
      const result = schedule.mock.results[index];
      return delay === entryDelay &&
        typeof callback === 'function' &&
        /setTransitionState\(['"]entering['"]\)/.test(Function.prototype.toString.call(callback)) &&
        result?.type === 'return'
        ? [result.value]
        : [];
    });

    // Keep the whole observation synchronous so elapsed time cannot dispose of a timer.
    cleanupStudioTest();
    expect(wrapper.findFlashbar()).toBeNull();
    verify({ entry, independent, onIndependentTimeout, cancelled: cancel.mock.calls.map(([handle]) => handle) });
  } finally {
    try {
      cleanupStudioTest();
    } finally {
      for (const result of schedule.mock.results) {
        if (result.type === 'return') clearTimer(result.value);
      }
      cancel.mockRestore();
      schedule.mockRestore();
      vi.unstubAllGlobals();
      if (clock === 'held') vi.useRealTimers();
    }
  }
}

it.each(clocks)('cancels a replacement Flashbar entry on the %s clock during cleanup', (clock) => {
  withReplacement(clock, ({ entry, cancelled }) => {
    expect(entry).toHaveLength(1);
    expect(cancelled).toContain(entry[0]);
  });
});

it.each(clocks)('leaves an independent timeout live on the %s clock during cleanup', (clock) => {
  withReplacement(clock, ({ independent, onIndependentTimeout, cancelled }) => {
    expect(cancelled).not.toContain(independent);
    expect(onIndependentTimeout).not.toHaveBeenCalled();
    if (clock === 'held') {
      vi.advanceTimersByTime(entryDelay);
      expect(onIndependentTimeout).toHaveBeenCalledTimes(1);
    }
  });
});
