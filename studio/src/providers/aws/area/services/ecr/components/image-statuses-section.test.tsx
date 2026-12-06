import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import {
  DESCRIBE_IMAGE_REPLICATION_STATUS,
  DESCRIBE_IMAGE_SIGNING_STATUS,
  readReplicationStatus,
  readSigningStatus,
} from '../image-status-api';
import { ReplicationStatusSection, SigningStatusSection } from './image-statuses-section';

vi.mock('../image-status-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../image-status-api')>()),
  readSigningStatus: vi.fn(),
  readReplicationStatus: vi.fn(),
}));

const signing = vi.mocked(readSigningStatus);
const replication = vi.mocked(readReplicationStatus);
const engineOrigin = 'http://127.0.0.1:8330';
const emulator = { endpoint: 'https://127.0.0.1:9330', port: 9330 };
const arn = 'arn:aws:signer:us-east-1:123456789012:/signing-profiles/demo';

beforeEach(() => {
  signing.mockReset().mockResolvedValue([]);
  replication.mockReset().mockResolvedValue([]);
});

function open(
  Section: typeof SigningStatusSection | typeof ReplicationStatusSection,
  result?: AreaConnection['result'],
) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Section connection={{ engineOrigin, result }} name="team/app" digest="sha256:abcd" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe.each([
  ['signing status', DESCRIBE_IMAGE_SIGNING_STATUS, SigningStatusSection, signing],
  ['replication status', DESCRIBE_IMAGE_REPLICATION_STATUS, ReplicationStatusSection, replication],
] as const)('%s', (thing, operation, Section, read) => {
  it('shows the loading and empty states', async () => {
    open(Section);
    expect(screen.getByText(`Loading ${thing}`)).toBeInTheDocument();
    expect(await screen.findByText(`No ${thing}`)).toBeInTheDocument();
  });

  it.each([
    [{ kind: 'engine-did-not-answer' }, undefined, /did not answer/],
    [{ kind: 'emulator-did-not-answer', message: 'Unavailable' }, 'not_started', /Not started on port/],
    [{ kind: 'emulator-did-not-answer', message: 'Unavailable' }, 'connect_error', /Not answering at/],
    [{ kind: 'not-implemented' }, undefined, new RegExp(`for ${operation}`)],
    [{ kind: 'access-denied', message: 'Status access refused' }, undefined, /Status access refused/],
    [{ kind: 'other', code: 'ServerException', message: 'Status read refused' }, undefined, /Status read refused/],
  ] as const)('shows and retries a read failure (%j, %s)', async (error, reason, message) => {
    read.mockRejectedValueOnce(new RequestError({ ...error, operation }));
    open(
      Section,
      reason === undefined
        ? undefined
        : { kind: 'emulator-unreachable', emulator, reason, message: 'Unavailable', checkedAt: 0 },
    );
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getAllByText(message).length).toBeGreaterThan(0);
    fireEvent.click(retry);
    expect(await screen.findByText(`No ${thing}`)).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  });
});

it('shows signing profiles, status words, failures and unknown statuses', async () => {
  signing.mockResolvedValue([
    {
      signingProfileArn: arn,
      status: { kind: 'known', value: 'FAILED' },
      failureCode: 'SIGNING_PROFILE_NOT_FOUND',
      failureReason: 'Missing signing profile',
    },
    {
      signingProfileArn: undefined,
      status: { kind: 'given', value: 'DEFERRED' },
      failureCode: undefined,
      failureReason: undefined,
    },
  ]);
  open(SigningStatusSection);
  const profile = await screen.findByRole('rowheader', { name: /signing-profiles\/demo/ });
  expect(profile).toHaveTextContent(arn);
  const table = within(screen.getByRole('table', { name: 'Signing status' }));
  expect(table.getAllByRole('columnheader').map((item) => item.textContent)).toEqual([
    'Signing profile',
    'Status',
    'Failure code',
    'Failure reason',
  ]);
  const failed = within(table.getByRole('row', { name: /Failed/ }));
  expect(failed.getByRole('cell', { name: 'SIGNING_PROFILE_NOT_FOUND' })).toBeInTheDocument();
  expect(failed.getByRole('cell', { name: 'Missing signing profile' })).toBeInTheDocument();
  const unknown = within(table.getByRole('row', { name: /DEFERRED/ }));
  expect(unknown.getByRole('rowheader', { name: '-' })).toBeInTheDocument();
  expect(unknown.getAllByRole('cell', { name: '-' })).toHaveLength(2);
});

it('shows replication regions, registries, status words, failures and unknown statuses', async () => {
  replication.mockResolvedValue([
    {
      region: 'us-west-2',
      registryId: '123456789012',
      status: { kind: 'known', value: 'IN_PROGRESS' },
      failureCode: 'ExampleCode',
    },
    {
      region: 'us-east-1',
      registryId: undefined,
      status: { kind: 'given', value: 'QUEUED' },
      failureCode: undefined,
    },
  ]);
  open(ReplicationStatusSection);
  await screen.findByRole('rowheader', { name: 'us-west-2' });
  const table = within(screen.getByRole('table', { name: 'Replication status' }));
  expect(table.getAllByRole('columnheader').map((item) => item.textContent)).toEqual([
    'Region',
    'Registry',
    'Status',
    'Failure code',
  ]);
  const first = within(table.getByRole('row', { name: /us-west-2/ }));
  expect(first.getByRole('cell', { name: '123456789012' })).toBeInTheDocument();
  expect(first.getByRole('cell', { name: 'In progress' })).toBeInTheDocument();
  expect(first.getByRole('cell', { name: 'ExampleCode' })).toBeInTheDocument();
  const unknown = within(table.getByRole('row', { name: /QUEUED/ }));
  expect(unknown.getAllByRole('cell', { name: '-' })).toHaveLength(2);
});
