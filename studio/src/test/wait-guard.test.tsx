// The guards of a wait and of a case (issue 696, R1 and R2; test-criteria.md, "Unit s1 —
// src/test/wait-guard.test.tsx"): a wait of Testing Library that names no timeout waits for its condition up to the
// guard `src/test/setup.ts` sets, so a result that comes later than the library's own second is still found; a wait
// that names a timeout keeps it; a case that names no bound runs under the default of `vite.config.ts`.

import { getConfig, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { describe, expect, it } from 'vitest';

/** How long after it is drawn the late text appears: more than the library's own default second. */
const LATE_MS = 1500;

/** Draws `text` `LATE_MS` after it is drawn itself, as a page does once its request has answered. */
function Late({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), LATE_MS);
    return () => clearTimeout(timer);
  }, []);
  return <p>{shown ? text : 'Waiting'}</p>;
}

describe('a wait that names no timeout', () => {
  it('waitFor, for a text drawn 1500 ms after the wait starts → the wait finds it', async () => {
    render(<Late text="Added an inbound rule" />);
    await waitFor(() => expect(screen.getByText('Added an inbound rule')).toBeInTheDocument());
  });

  it('findByText, for a text drawn 1500 ms after it starts → it finds the text', async () => {
    render(<Late text="Created internet gateway" />);
    expect(await screen.findByText('Created internet gateway')).toBeInTheDocument();
  });
});

describe('a wait that names its own timeout', () => {
  it('waitFor with a timeout of 50 ms, for a text never drawn → it fails naming the text', async () => {
    render(<p>Something else</p>);
    await expect(waitFor(() => screen.getByText('Never drawn'), { timeout: 50 })).rejects.toThrow(
      'Unable to find an element with the text: Never drawn',
    );
  });
});

describe('the guards', () => {
  it("the default wait Testing Library reports → the shared setup's guard of 10 000 ms", () => {
    expect(getConfig().asyncUtilTimeout).toBe(10_000);
  });

  it('the bound Vitest gives this case, which names none → 30 000 ms', ({ task }) => {
    expect(task.timeout).toBe(30_000);
  });
});
