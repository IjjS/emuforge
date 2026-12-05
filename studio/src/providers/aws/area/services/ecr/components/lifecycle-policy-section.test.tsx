import type { ECRClient } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { FlashItem } from '../../../components/page-flash';
import { lifecyclePolicyPath } from '../paths';
import { LifecyclePolicySection } from './lifecycle-policy-section';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: { input: object }) => Promise<object>>();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const operation = 'GetLifecyclePolicy';
const text = '{"rules":[{"rulePriority":1}]}';
const emulator = { endpoint: 'https://127.0.0.1:9313', port: 9313 };

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

afterEach(() => vi.unstubAllGlobals());

function mount(result?: AreaConnection['result']) {
  const onDelete = vi.fn();
  const onStarted = vi.fn();
  function Section() {
    const [flash, setFlash] = useState<FlashItem>();
    return (
      <>
        <div aria-label="Page flash">
          {flash?.header} {flash?.content}
        </div>
        <LifecyclePolicySection
          connection={{ engineOrigin: endpoint, result }}
          name={name}
          deleteUnavailable={false}
          onDelete={onDelete}
          onPreviewStarted={() => {
            onStarted();
            setFlash({ type: 'success', content: `Preview of ${name} started.` });
          }}
          onPreviewFailed={setFlash}
        />
      </>
    );
  }
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Section />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, onDelete, onStarted };
}

it('shows loading and the absent policy state, with Edit available', async () => {
  send.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'LifecyclePolicyNotFoundException' }));
  mount();
  expect(screen.getByText('Loading lifecycle policy')).toBeInTheDocument();
  expect(await screen.findByText('No lifecycle policy')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Edit lifecycle policy' })).toHaveAttribute(
    'href',
    lifecyclePolicyPath(name),
  );
  for (const action of ['Delete', 'Preview']) {
    const button = screen.getByRole('button', { name: `${action} lifecycle policy` });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('No lifecycle policy is set.');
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
  send.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ lifecyclePolicyText: text });
  const { container } = mount(result);
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(container).toHaveTextContent(message);
  if (failure.kind === 'not-implemented') expect(container).toHaveTextContent(operation);
  fireEvent.click(retry);
  expect(await screen.findByRole('button', { name: 'Copy lifecycle policy' })).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(2);
});

it.each([
  [text, '{\n  "rules": [\n    {\n      "rulePriority": 1\n    }\n  ]\n}'],
  ['{"rules":[],"rules":[ ]}', '{"rules":[],"rules":[ ]}'],
])('lays out the text only when it round-trips (%s)', async (input, displayed) => {
  send.mockResolvedValueOnce({ lifecyclePolicyText: input, lastEvaluatedAt: new Date('2026-11-10T15:30:00Z') });
  const { container } = mount();
  await screen.findByRole('button', { name: 'Copy lifecycle policy' });
  expect(container.querySelector('pre')?.textContent).toBe(displayed);
  expect(container).not.toHaveTextContent(/2026|Nov/);
});

it.each([true, false])('copies the original text and gives the clipboard result (success=%s)', async (success) => {
  const writeText = vi.fn(async () => {
    if (!success) throw new DOMException('denied', 'NotAllowedError');
  });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  send.mockResolvedValueOnce({ lifecyclePolicyText: text });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Copy lifecycle policy' }));
  expect(
    await screen.findByText(success ? 'Lifecycle policy copied' : 'Lifecycle policy could not be copied'),
  ).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
});

it('starts the stored policy preview once while pending and reports success', async () => {
  let resolveRequest!: (answer: object) => void;
  const request = new Promise<object>((resolve) => {
    resolveRequest = resolve;
  });
  send.mockResolvedValueOnce({ lifecyclePolicyText: text }).mockReturnValueOnce(request);
  const { container, onStarted } = mount();
  await screen.findByRole('button', { name: 'Copy lifecycle policy' });
  const preview = screen.getByRole('button', { name: 'Preview lifecycle policy' });
  fireEvent.click(preview);
  fireEvent.click(preview);
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[0]).toMatchObject({ input: { repositoryName: name } });
  expect(send.mock.calls[1]?.[0].input).toEqual({ repositoryName: name });
  expect(
    createWrapper(container)
      .findButton('[aria-label="Preview lifecycle policy"]')
      ?.findLoadingIndicator()
      ?.getElement(),
  ).toBeInTheDocument();
  await act(async () => resolveRequest({ status: 'IN_PROGRESS' }));
  expect(screen.getByLabelText('Page flash')).toHaveTextContent('Preview of team/app started.');
  expect(onStarted).toHaveBeenCalledOnce();
});

it.each(['LifecyclePolicyPreviewInProgressException', 'LifecyclePolicyNotFoundException'])(
  'reports a refused start (%s) without reporting it started',
  async (code) => {
    send.mockResolvedValueOnce({ lifecyclePolicyText: text }).mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: 'StartLifecyclePolicyPreview',
        code,
        message: 'The emulator refused the start',
      }),
    );
    const { onStarted } = mount();
    await screen.findByRole('button', { name: 'Copy lifecycle policy' });
    fireEvent.click(screen.getByRole('button', { name: 'Preview lifecycle policy' }));
    expect(await screen.findByText(code)).toBeInTheDocument();
    expect(screen.getByLabelText('Page flash')).toHaveTextContent('StartLifecyclePolicyPreview failed');
    expect(screen.getByLabelText('Page flash')).toHaveTextContent('The emulator refused the start');
    expect(onStarted).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(2);
  },
);

it('shows 501 and leaves the preview action visible and unavailable', async () => {
  send.mockResolvedValueOnce({ lifecyclePolicyText: text }).mockRejectedValueOnce(
    new RequestError({
      kind: 'not-implemented',
      operation: 'StartLifecyclePolicyPreview',
    }),
  );
  const { onStarted } = mount();
  await screen.findByRole('button', { name: 'Copy lifecycle policy' });
  const preview = screen.getByRole('button', { name: 'Preview lifecycle policy' });
  fireEvent.click(preview);
  await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent('Not implemented by the emulator'));
  expect(screen.getByLabelText('Page flash')).toHaveTextContent('StartLifecyclePolicyPreview');
  expect(preview).toHaveAttribute('aria-disabled', 'true');
  expect(preview).toHaveAccessibleDescription('StartLifecyclePolicyPreview is not implemented by the emulator.');
  fireEvent.click(preview);
  expect(send).toHaveBeenCalledTimes(2);
  expect(onStarted).not.toHaveBeenCalled();
});
