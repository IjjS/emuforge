import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { imagePath } from '../paths';
import { LIST_IMAGE_REFERRERS, listReferrers, type Referrer } from '../referrers-api';
import { ReferrersSection } from './referrers-section';

vi.mock('../referrers-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../referrers-api')>()),
  listReferrers: vi.fn(),
}));

const read = vi.mocked(listReferrers);
const engineOrigin = 'http://127.0.0.1:8330';
const emulator = { endpoint: 'https://127.0.0.1:9330', port: 9330 };
const name = 'team/app';
const digest = 'sha256:abcd';
const first = {
  digest: 'sha256:face',
  artifactType: 'application/vnd.example.attestation',
  mediaType: 'application/vnd.oci.image.manifest.v1+json',
  size: 125,
  annotations: [
    { key: 'name', value: '<b>attestation</b>' },
    { key: 'source', value: 'build' },
  ],
  status: { kind: 'known', value: 'ACTIVE' },
} satisfies Referrer;
const second: Referrer = {
  digest: 'sha256:dead',
  artifactType: undefined,
  mediaType: undefined,
  size: undefined,
  annotations: [],
  status: { kind: 'known', value: 'ARCHIVED' },
};

beforeEach(() => {
  read.mockReset().mockResolvedValue({ items: [] });
});

function open(result?: AreaConnection['result']) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ReferrersSection connection={{ engineOrigin, result }} name={name} digest={digest} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it('shows loading, then No referrers with no next page', async () => {
  open();
  expect(screen.getByText('Loading referrers')).toBeInTheDocument();
  expect(await screen.findByText('No referrers')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next referrers page' })).not.toBeInTheDocument();
});

it.each([
  [{ kind: 'engine-did-not-answer' }, undefined, /did not answer/],
  [{ kind: 'emulator-did-not-answer', message: 'Unavailable' }, 'not_started', /Not started on port/],
  [{ kind: 'emulator-did-not-answer', message: 'Unavailable' }, 'connect_error', /Not answering at/],
  [{ kind: 'not-implemented' }, undefined, /for ListImageReferrers/],
  [{ kind: 'access-denied', message: 'Referrers access refused' }, undefined, /Referrers access refused/],
  [{ kind: 'other', code: 'ServerException', message: 'Referrers read refused' }, undefined, /Referrers read refused/],
] as const)('shows and retries a referrers read failure (%j, %s)', async (error, reason, message) => {
  read.mockRejectedValueOnce(new RequestError({ ...error, operation: LIST_IMAGE_REFERRERS }));
  open(
    reason === undefined
      ? undefined
      : { kind: 'emulator-unreachable', emulator, reason, message: 'Unavailable', checkedAt: 0 },
  );
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.getAllByText(message).length).toBeGreaterThan(0);
  fireEvent.click(retry);
  expect(await screen.findByText('No referrers')).toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(2);
});

it('shows digest links in the same repository and the row values as text', async () => {
  read.mockResolvedValue({ items: [first, second] });
  const { container } = open();
  const link = await screen.findByRole('link', { name: 'sha256:face' });
  expect(link).toHaveAttribute('href', imagePath(name, 'sha256:face'));
  expect(screen.getByRole('link', { name: 'sha256:dead' })).toHaveAttribute('href', imagePath(name, 'sha256:dead'));
  const table = within(screen.getByRole('table', { name: 'Referrers' }));
  expect(table.getAllByRole('columnheader').map((item) => item.textContent)).toEqual([
    'Digest',
    'Artifact type',
    'Media type',
    'Size',
    'Status',
    'Annotations',
  ]);
  const row = within(table.getByRole('row', { name: /sha256:face/ }));
  expect(row.getByRole('cell', { name: first.artifactType })).toBeInTheDocument();
  expect(row.getByRole('cell', { name: first.mediaType })).toBeInTheDocument();
  expect(row.getByRole('cell', { name: '125 bytes' })).toBeInTheDocument();
  expect(row.getByRole('cell', { name: 'Active' })).toBeInTheDocument();
  expect(row.getByText('<b>attestation</b>').parentElement).toHaveTextContent('name: <b>attestation</b>');
  expect(row.getByText('build').parentElement).toHaveTextContent('source: build');
  expect(container.querySelector('b')).toBeNull();
  const missing = within(table.getByRole('row', { name: /sha256:dead/ }));
  expect(missing.getByRole('cell', { name: 'Archived' })).toBeInTheDocument();
  expect(missing.getAllByRole('cell', { name: '-' })).toHaveLength(4);
});

it('uses the referrers token and stops when the final page has none', async () => {
  read.mockResolvedValueOnce({ items: [first], next: 'referrers-next' }).mockResolvedValueOnce({ items: [second] });
  open();
  await screen.findByRole('link', { name: 'sha256:face' });
  fireEvent.click(screen.getByRole('button', { name: 'Next referrers page' }));
  expect(await screen.findByRole('link', { name: 'sha256:dead' })).toBeInTheDocument();
  expect(read).toHaveBeenLastCalledWith(engineOrigin, name, digest, 'referrers-next', expect.any(AbortSignal));
  expect(screen.getByRole('button', { name: 'Next referrers page' })).toHaveAttribute('aria-disabled', 'true');
});
