import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { RecordDataView } from './record-data-view';

const encode = (value: string) => new TextEncoder().encode(value);

function show(bytes: Uint8Array) {
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <RecordDataView bytes={bytes} />
        </AreaRootContext>
      </div>
    );
  }
  return render(<Area />);
}

afterEach(() => vi.unstubAllGlobals());

it.each(['hello ✓', 'a'.repeat(256)])('shows short text whole without a Show all control', (text) => {
  show(encode(text));
  expect(screen.getByText(text)).toBeVisible();
  expect(screen.getByText(text)).toHaveClass('aws-area-value-text');
  expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeInTheDocument();
});

it('renders markup and URLs as literal, noninteractive text', () => {
  const text = '<img src=x onerror=alert(1)>\nhttps://example.test';
  const { container } = show(encode(text));
  expect(container).toHaveTextContent(text, { normalizeWhitespace: false });
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(container.querySelector('img')).toBeNull();
});

it('shows binary data as base64 and labels its encoding', () => {
  show(Uint8Array.of(255, 254, 0, 128));
  expect(screen.getByText('//4AgA==')).toBeVisible();
  expect(screen.getByText('//4AgA==')).toHaveClass('aws-area-value-name');
  expect(screen.getByText('Shown as base64: this data is not UTF-8 text.')).toBeVisible();
});

it('reveals and copies the complete displayed value only when requested', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const preview = 'a'.repeat(256);
  const whole = `${preview}\n✓`;
  show(encode(whole));
  expect(screen.getByText(preview)).toBeVisible();
  expect(screen.getByText('First 256 characters of 258.')).toBeVisible();
  expect(screen.queryByText(/✓/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
  await screen.findByRole('dialog', { name: 'Record data' });
  const modal = createWrapper().findModal();
  expect(modal?.findContent().getElement()).toHaveTextContent(whole, { normalizeWhitespace: false });
  expect(modal?.findContent().getElement().querySelector('.aws-area-value-text')?.textContent).toBe(whole);
  fireEvent.click(screen.getByRole('button', { name: 'Copy data' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(whole));
});

it('shows a dash for empty data', () => {
  show(new Uint8Array());
  expect(screen.getByText('-')).toBeVisible();
});
