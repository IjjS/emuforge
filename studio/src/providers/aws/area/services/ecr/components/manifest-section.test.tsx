import type { ECRClient } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import type { AreaConnection } from '../../../components/emulator-line';
import { ManifestSection } from './manifest-section';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: { input: object }) => Promise<object>>();
const engineOrigin = 'http://127.0.0.1:8330';
const emulator = { endpoint: 'https://127.0.0.1:9330', port: 9330 };
const text = '{\n  "x" : "<script>alert(1)</script>"\n}\n';
const media = 'application/vnd.oci.image.manifest.v1+json';
const manifest = { images: [{ imageManifest: text, imageManifestMediaType: media, imageManifestSize: 45 }] };

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});
afterEach(() => vi.unstubAllGlobals());

function open(result?: AreaConnection['result']) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ManifestSection connection={{ engineOrigin, result }} name="team/app" digest="sha256:abcd" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it('loads and shows the original preformatted text, media type and byte count', async () => {
  send.mockResolvedValue(manifest);
  const { container } = open();
  expect(screen.getByText('Loading manifest')).toBeInTheDocument();
  const pane = await screen.findByRole('region', { name: 'Manifest text' });
  expect(pane.querySelector('pre')?.textContent).toBe(text);
  expect(container.querySelector('script')).toBeNull();
  expect(screen.getByText(media)).toBeInTheDocument();
  expect(screen.getByText('45 bytes')).toBeInTheDocument();
});

it('shows a long line whole in a scroll pane with missing values marked', async () => {
  const line = 'a'.repeat(100_000);
  send.mockResolvedValue({ images: [{ imageManifest: line }] });
  open();
  const pane = await screen.findByRole('region', { name: 'Manifest text' });
  expect(pane).toHaveStyle({ overflow: 'auto' });
  expect(pane.style.maxHeight).toBe('20em');
  expect(pane.querySelector('pre')?.textContent).toBe(line);
  expect(screen.getAllByText('-')).toHaveLength(2);
});

it('shows and describes horizontal overflow as the focusable pane resizes', async () => {
  const hint = 'Scroll sideways to read the full manifest.';
  const measurements = new Map<Element, () => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly measure: () => void) {}

      observe(element: Element) {
        measurements.set(element, this.measure);
      }

      disconnect() {}
    },
  );
  send.mockResolvedValue(manifest);
  open();
  const pane = await screen.findByRole('region', { name: 'Manifest text' });
  expect(screen.queryByText(hint)).not.toBeInTheDocument();
  expect(pane).not.toHaveAccessibleDescription();
  pane.focus();
  expect(pane).toHaveFocus();

  Object.defineProperty(pane, 'scrollWidth', { value: 400 });
  Object.defineProperty(pane, 'clientWidth', { configurable: true, value: 320 });
  const measure = measurements.get(pane);
  if (!measure) throw new Error('Expected the manifest pane to be observed');
  act(measure);
  expect(screen.getByText(hint)).toBeVisible();
  expect(pane).toHaveAccessibleDescription(hint);
  expect(pane).toHaveFocus();

  Object.defineProperty(pane, 'clientWidth', { value: 400 });
  act(measure);
  expect(screen.queryByText(hint)).not.toBeInTheDocument();
  expect(pane).not.toHaveAccessibleDescription();
  expect(pane.querySelector('pre')?.textContent).toBe(text);
});

it.each([true, false])('copies exactly and reports the clipboard result (success=%s)', async (success) => {
  send.mockResolvedValue(manifest);
  const writeText = vi.fn(async () => {
    if (!success) throw new Error('Clipboard denied');
  });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Copy manifest' }));
  expect(writeText).toHaveBeenCalledWith(text);
  expect(await screen.findByText(success ? 'Manifest copied' : 'Manifest could not be copied')).toBeInTheDocument();
});

it('shows a per-image refusal without a copy action', async () => {
  send.mockResolvedValue({ failures: [{ failureCode: 'ImageNotFound', failureReason: 'The image disappeared' }] });
  open();
  expect(await screen.findByText('ImageNotFound')).toBeInTheDocument();
  expect(screen.getByText(/The image disappeared/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy manifest' })).not.toBeInTheDocument();
});

it.each([
  ['The image disappeared', 'The image disappeared'],
  [undefined, 'The emulator returned no manifest.'],
] as const)('shows the reason or fallback for a refusal without a code (reason=%s)', async (failureReason, detail) => {
  send.mockResolvedValue({ failures: [{ failureReason }] });
  const { container } = open();
  await screen.findByRole('button', { name: 'Retry' });
  expect(createWrapper(container).findStatusIndicator()?.getElement()).toHaveTextContent('BatchGetImage failed');
  expect(screen.getByText(detail)).toBeVisible();
  expect(screen.queryByText('BatchGetImage', { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy manifest' })).not.toBeInTheDocument();
});

it.each([
  ['engine unreachable', new TypeError('Failed to fetch'), undefined, 'did not answer'],
  [
    'emulator not started',
    { name: 'EmulatorUnavailable', $fault: 'client', $metadata: { httpStatusCode: 502 } },
    'not_started',
    'Not started on port',
  ],
  [
    'emulator unreachable',
    { name: 'EmulatorUnavailable', $fault: 'client', $metadata: { httpStatusCode: 502 } },
    'connect_error',
    'Not answering at',
  ],
  ['unimplemented', { $metadata: { httpStatusCode: 501 } }, undefined, 'for BatchGetImage'],
  [
    'denied',
    {
      name: 'AccessDeniedException',
      $fault: 'client',
      $metadata: { httpStatusCode: 403 },
      message: 'Manifest access refused',
    },
    undefined,
    'Manifest access refused',
  ],
  [
    'refused',
    { name: 'ServerException', $fault: 'client', $metadata: { httpStatusCode: 500 }, message: 'Manifest read refused' },
    undefined,
    'Manifest read refused',
  ],
] as const)('shows %s and retries the manifest read', async (_case, failure, reason, message) => {
  send.mockRejectedValueOnce(failure).mockResolvedValue(manifest);
  open(
    reason === undefined
      ? undefined
      : { kind: 'emulator-unreachable', emulator, reason, message: 'Unavailable', checkedAt: 0 },
  );
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.getAllByText(new RegExp(message)).length).toBeGreaterThan(0);
  fireEvent.click(retry);
  expect(await screen.findByRole('region', { name: 'Manifest text' })).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(2);
});
