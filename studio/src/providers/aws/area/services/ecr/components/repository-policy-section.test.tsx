import type { ECRClient } from '@aws-sdk/client-ecr';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { repositoryPolicyPath } from '../paths';
import { RepositoryPolicySection } from './repository-policy-section';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: { input: object }) => Promise<object>>();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const operation = 'GetRepositoryPolicy';
const text = '{\n  "Note" : "<script>alert(1)</script>"\n}';
const emulator = { endpoint: 'https://127.0.0.1:9313', port: 9313 };

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

afterEach(() => vi.unstubAllGlobals());

function mount(result?: AreaConnection['result']) {
  const onDelete = vi.fn();

  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <RepositoryPolicySection
          connection={{ engineOrigin: endpoint, result }}
          name={name}
          deleteUnavailable={false}
          onDelete={onDelete}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, onDelete };
}

it('shows loading and the absent policy state, with Edit available', async () => {
  send.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'RepositoryPolicyNotFoundException' }));
  mount();
  expect(screen.getByText('Loading repository policy')).toBeInTheDocument();
  expect(await screen.findByText('No repository policy')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Edit repository policy' })).toHaveAttribute(
    'href',
    repositoryPolicyPath(name),
  );
  for (const action of ['Delete']) {
    const button = screen.getByRole('button', { name: `${action} repository policy` });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('No repository policy is set.');
  }
});

const failures: [string, RequestFailure, string, AreaConnection['result']?][] = [
  ['engine silence', { kind: 'engine-did-not-answer', operation }, 'did not answer'],
  [
    'emulator stopped',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    'Not started on port 9313',
    { kind: 'emulator-unreachable', reason: 'not_started', message: '', checkedAt: 0, emulator },
  ],
  [
    'emulator silence',
    { kind: 'emulator-did-not-answer', operation, message: 'Timed out' },
    'The emulator did not answer',
  ],
  ['501', { kind: 'not-implemented', operation }, 'Not implemented by the emulator'],
  [
    'access denied',
    { kind: 'access-denied', operation, message: 'Denied for this session' },
    'Denied for this session',
  ],
  [
    'other refusal',
    { kind: 'other', operation, code: 'ServerException', message: 'Try later' },
    'ServerException: Try later',
  ],
];

it.each(failures)('shows a failed read (%s) and retries it', async (_, failure, message, result) => {
  send.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ policyText: text });
  const { container } = mount(result);
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(container).toHaveTextContent(message);
  if (failure.kind === 'not-implemented') expect(container).toHaveTextContent(operation);
  fireEvent.click(retry);
  expect(await screen.findByRole('button', { name: 'Copy repository policy' })).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(2);
});

it('keeps the stored policy as plain preformatted text and enables its actions', async () => {
  send.mockResolvedValueOnce({ policyText: text });
  const { container, onDelete } = mount();
  await screen.findByRole('button', { name: 'Copy repository policy' });
  expect(container.querySelector('pre')?.textContent).toBe(text);
  expect(container.querySelector('script')).toBeNull();
  expect(screen.getByRole('link', { name: 'Edit repository policy' })).toHaveAttribute(
    'href',
    repositoryPolicyPath(name),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete repository policy' }));
  expect(onDelete).toHaveBeenCalledOnce();
});

it.each([true, false])('copies the original text and gives the clipboard result (success=%s)', async (success) => {
  const writeText = vi.fn(async () => {
    if (!success) throw new DOMException('denied', 'NotAllowedError');
  });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  send.mockResolvedValueOnce({ policyText: text });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Copy repository policy' }));
  expect(
    await screen.findByText(success ? 'Repository policy copied' : 'Repository policy could not be copied'),
  ).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
});
