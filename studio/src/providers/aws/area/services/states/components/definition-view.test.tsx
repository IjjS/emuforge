import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { DefinitionView } from './definition-view';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('shows a definition stored on one line indented, and copy gives the stored text', async () => {
  const stored = '{"StartAt":"A","States":{"A":{"Type":"Pass","End":true}}}';
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const { container } = render(<DefinitionView definition={stored} />);

  const header = createWrapper(container).findContainer()?.findHeader()?.findHeader();
  expect(header?.findDescription()?.getElement()).toHaveTextContent(
    'Indented for reading. Copy gives the text as the emulator stores it.',
  );
  const code = container.querySelector('.aws-area-value') as HTMLElement;
  expect(code.textContent).toBe(JSON.stringify(JSON.parse(stored), null, 2));
  expect(code.textContent).toContain('\n  "StartAt": "A",');

  fireEvent.click(screen.getByRole('button', { name: 'Copy definition' }));
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(stored);
  });
});
