import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { DESCRIBE_IMAGE_SCAN_FINDINGS, readScan, type ScanRead } from '../scan-api';
import { ScanSection } from './scan-section';

vi.mock('../scan-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../scan-api')>()),
  readScan: vi.fn(),
}));

const read = vi.mocked(readScan);
const engineOrigin = 'http://127.0.0.1:8330';
const emulator = { endpoint: 'https://127.0.0.1:9330', port: 9330 };
const completedAt = new Date('2026-12-04T17:30:00Z');
const completedDescription = 'The scan was completed successfully.';
const uri = 'https://example.test/findings';
const complete: Extract<ScanRead, { kind: 'scan' }> = {
  kind: 'scan',
  status: { kind: 'known', value: 'COMPLETE' },
  description: completedDescription,
  completedAt,
  counts: [],
  findings: [],
  next: undefined,
};
const finding = {
  name: 'CVE-one',
  severity: { kind: 'known', value: 'HIGH' } as const,
  attributes: [
    { key: 'package_name', value: '<b>openssl</b>' },
    { key: 'package_version', value: '3.1' },
  ],
  description: 'Finding from the emulator',
  uri,
};

beforeEach(() => {
  read.mockReset().mockResolvedValue({ kind: 'none' });
});

function open(result?: AreaConnection['result'], start = vi.fn()) {
  function Subject() {
    const [starting, setStarting] = useState(false);
    return (
      <ScanSection
        connection={{ engineOrigin, result }}
        name="team/app"
        digest="sha256:abcd"
        findingsRevision={0}
        starting={starting}
        unavailable={false}
        onStart={() => {
          start();
          setStarting(true);
        }}
      />
    );
  }
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Subject />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function summaryValue(container: HTMLElement, label: string) {
  return createWrapper(container)
    .findKeyValuePairs()
    ?.findItems()
    .find((item) => item.findLabel()?.getElement().textContent === label)
    ?.findValue()
    ?.getElement();
}

it('shows loading before the first read, then No scan and Start scan', async () => {
  open();
  expect(screen.getByText('Loading scan')).toBeInTheDocument();
  expect(await screen.findByText('No scan')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start scan' })).toBeEnabled();
});

it.each([
  [{ kind: 'engine-did-not-answer' }, undefined, /did not answer/],
  [{ kind: 'emulator-did-not-answer', message: 'Unavailable' }, 'not_started', /Not started on port/],
  [{ kind: 'emulator-did-not-answer', message: 'Unavailable' }, 'connect_error', /Not answering at/],
  [{ kind: 'not-implemented' }, undefined, /for DescribeImageScanFindings/],
  [{ kind: 'access-denied', message: 'Scan access refused' }, undefined, /Scan access refused/],
  [{ kind: 'other', code: 'ServerException', message: 'Scan read refused' }, undefined, /Scan read refused/],
] as const)('shows and retries a scan read failure (%j, %s)', async (error, reason, message) => {
  read.mockRejectedValueOnce(new RequestError({ ...error, operation: DESCRIBE_IMAGE_SCAN_FINDINGS }));
  open(
    reason === undefined
      ? undefined
      : { kind: 'emulator-unreachable', emulator, reason, message: 'Unavailable', checkedAt: 0 },
  );
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.getAllByText(message).length).toBeGreaterThan(0);
  fireEvent.click(retry);
  expect(await screen.findByText('No scan')).toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(2);
});

it('shows the completed scan summary and the findings as text', async () => {
  read.mockResolvedValue({
    ...complete,
    counts: [
      { severity: { kind: 'known', value: 'HIGH' }, count: 1 },
      { severity: { kind: 'known', value: 'LOW' }, count: 1 },
    ],
    findings: [finding, { ...finding, name: 'CVE-two', severity: { kind: 'known', value: 'LOW' } }],
  });
  const { container } = open();
  expect(await screen.findByText('Complete')).toBeInTheDocument();
  expect(screen.getByText(completedDescription)).toBeInTheDocument();
  expect(summaryValue(container, 'Completed')).toHaveTextContent(creationDateText(completedAt));
  expect(screen.getByText('Findings by severity')).toBeInTheDocument();
  expect(screen.getAllByText(/^(High|Low): 1$/).map((item) => item.textContent)).toEqual(['High: 1', 'Low: 1']);
  const table = within(screen.getByRole('table', { name: 'Findings' }));
  expect(table.getAllByRole('columnheader').map((item) => item.textContent)).toEqual([
    'Name',
    'Severity',
    'Package',
    'Description',
    'URI',
  ]);
  const first = within(table.getByRole('row', { name: /CVE-one/ }));
  expect(first.getByRole('cell', { name: 'High' })).toBeInTheDocument();
  expect(first.getByText('<b>openssl</b>').parentElement).toHaveTextContent('package_name: <b>openssl</b>');
  expect(first.getByText('3.1').parentElement).toHaveTextContent('package_version: 3.1');
  expect(first.getByRole('cell', { name: finding.description })).toBeInTheDocument();
  expect(
    first.getByText((_text, element) => element?.tagName === 'SPAN' && element.textContent === uri),
  ).toBeInTheDocument();
  expect(first.queryByRole('link')).not.toBeInTheDocument();
  expect(table.getByRole('row', { name: /CVE-two Low/ })).toBeInTheDocument();
  expect(container.querySelector('b')).toBeNull();
});

it('shows an empty completed scan and no next page', async () => {
  read.mockResolvedValue(complete);
  const { container } = open();
  expect(await screen.findByText('No findings')).toBeInTheDocument();
  expect(summaryValue(container, 'Findings by severity')).toHaveTextContent(/^-$/);
  expect(screen.queryByRole('button', { name: 'Next findings page' })).not.toBeInTheDocument();
});

it('shows a failure description and no findings table', async () => {
  read.mockResolvedValue({
    ...complete,
    status: { kind: 'known', value: 'FAILED' },
    description: 'UnsupportedImageError: The image is not supported.',
    completedAt: undefined,
  });
  open();
  expect(await screen.findByText('Failed')).toBeInTheDocument();
  expect(screen.getByText('UnsupportedImageError: The image is not supported.')).toBeInTheDocument();
  expect(screen.queryByRole('table', { name: 'Findings' })).not.toBeInTheDocument();
});

it('shows an unknown status as given', async () => {
  read.mockResolvedValue({ ...complete, status: { kind: 'given', value: 'DEFERRED' } });
  open();
  expect(await screen.findByText('DEFERRED')).toBeInTheDocument();
});

it.each([
  ['PENDING', 'Pending'],
  ['IN_PROGRESS', 'In progress'],
] as const)('shows %s as running', async (value, label) => {
  read.mockResolvedValue({ ...complete, status: { kind: 'known', value } });
  open();
  expect(await screen.findByText('Scan in progress')).toBeInTheDocument();
  expect(screen.getByText(label)).toBeInTheDocument();
});

it('reads the next token and returns to the retained first page', async () => {
  read
    .mockResolvedValueOnce({ ...complete, findings: [finding], next: 'findings-next' })
    .mockResolvedValueOnce({ ...complete, findings: [{ ...finding, name: 'CVE-two' }] });
  open();
  expect(await screen.findByText('CVE-one')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next findings page' }));
  expect(await screen.findByText('CVE-two')).toBeInTheDocument();
  expect(read).toHaveBeenLastCalledWith(
    engineOrigin,
    'team/app',
    'sha256:abcd',
    'findings-next',
    expect.any(AbortSignal),
  );
  expect(screen.getByRole('button', { name: 'Next findings page' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Previous findings page' }));
  expect(screen.getByText('CVE-one')).toBeInTheDocument();
  expect(screen.queryByText('CVE-two')).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(2);
});

it('shows Start scan working and blocks a second press', async () => {
  const start = vi.fn();
  const { container } = open(undefined, start);
  await screen.findByText('No scan');
  const button = screen.getByRole('button', { name: 'Start scan' });
  fireEvent.click(button);
  expect(createWrapper(container).findButton()?.findLoadingIndicator()).not.toBeNull();
  fireEvent.click(button);
  expect(start).toHaveBeenCalledTimes(1);
});
