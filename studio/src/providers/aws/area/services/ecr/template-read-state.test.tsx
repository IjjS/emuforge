import Flashbar from '@cloudscape-design/components/flashbar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, requestFailure, type RequestFailure } from '../../../../../lib/aws/request';
import { DESCRIBE_TEMPLATES, readTemplate, UPDATE_TEMPLATE } from './template-api';
import { TemplateActionFailure, templateActionFailureItem, TemplateReadFailure } from './template-feedback';
import { TEMPLATES_PATH } from './template-paths';
import { useTemplate } from './template-queries';
import { TemplateReadState } from './template-read-state';

vi.mock('./template-api', async (original) => ({
  ...(await original<typeof import('./template-api')>()),
  readTemplate: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8308';
const prefix = 'team/cache';

beforeEach(() => {
  vi.mocked(readTemplate).mockReset();
});

function ExactTemplate({ name }: { name: string }) {
  const state = useTemplate(endpoint, name);
  return state.kind === 'found' ? (
    <button type="button">Edit</button>
  ) : (
    <TemplateReadState prefix={name} state={state} />
  );
}

function renderExact(name = prefix) {
  const client = new QueryClient();
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ExactTemplate name={name} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it('shows exact loading and offers only the way back when the template is missing', async () => {
  vi.mocked(readTemplate).mockResolvedValueOnce({ kind: 'missing' });
  renderExact();

  expect(screen.getByText('Loading repository creation template')).toBeVisible();
  const back = await screen.findByRole('link', { name: 'Back to repository creation templates' });
  expect(back).toHaveAttribute('href', TEMPLATES_PATH);
  expect(screen.getByText('not found', { exact: false }).parentElement).toHaveTextContent(
    'Repository creation template team/cache not found',
  );
  expect(screen.queryByRole('button')).toBeNull();
});

it('offers the same missing state for an invalid decoded prefix without querying', () => {
  renderExact('team%2Fcache');
  expect(screen.getByRole('link', { name: 'Back to repository creation templates' })).toHaveAttribute(
    'href',
    TEMPLATES_PATH,
  );
  expect(readTemplate).not.toHaveBeenCalled();
  expect(screen.queryByRole('button')).toBeNull();
});

it('retries the same failed exact read and shows the state from the fresh result', async () => {
  const user = userEvent.setup();
  vi.mocked(readTemplate)
    .mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: DESCRIBE_TEMPLATES,
        code: 'ServerException',
        message: 'Try again.',
      }),
    )
    .mockResolvedValueOnce({ kind: 'found', registryId: undefined, template: { prefix } });
  renderExact();

  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.getByText(DESCRIBE_TEMPLATES)).toBeVisible();
  expect(screen.getByText('Try again.', { exact: false })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  await user.click(retry);
  expect(await screen.findByRole('button', { name: 'Edit' })).toBeVisible();
  expect(readTemplate).toHaveBeenCalledTimes(2);
  expect(readTemplate).toHaveBeenLastCalledWith(endpoint, prefix, expect.any(AbortSignal));
});

type FeedbackExample = {
  title: string;
  reason: string;
  failure: (operation: string) => RequestFailure;
  recovery?: string;
  connectionLink?: true;
};

const examples: FeedbackExample[] = [
  {
    title: 'Access denied',
    reason: 'Access blocked by the session policy.',
    failure: (operation) => ({ kind: 'access-denied', operation, message: 'Access blocked by the session policy.' }),
  },
  {
    title: '',
    reason: 'InvalidParameterException: The input was refused.',
    failure: (operation) => ({
      kind: 'other',
      operation,
      code: 'InvalidParameterException',
      message: 'The input was refused.',
    }),
  },
  {
    title: 'The engine is not answering',
    reason: '',
    failure: (operation) => ({ kind: 'engine-did-not-answer', operation }),
    recovery: 'Check the engine connection.',
  },
  {
    title: 'The emulator is not answering',
    reason: 'The upstream timed out.',
    failure: (operation) => ({ kind: 'emulator-did-not-answer', operation, message: 'The upstream timed out.' }),
    recovery: 'Check the emulator in Connection status.',
    connectionLink: true,
  },
  {
    title: 'Not implemented by the emulator',
    reason: 'This operation is unavailable.',
    failure: (operation) =>
      requestFailure(operation, {
        name: 'NotImplemented',
        message: 'This operation is unavailable.',
        $fault: 'server',
        $metadata: { httpStatusCode: 501 },
      }),
  },
];

it.each(examples)('shares $title feedback across list, exact, choice and action states', (example) => {
  const retry = vi.fn();
  const failed = (operation: string) => example.failure(operation);
  const action = { action: 'Saving changes', failure: failed(UPDATE_TEMPLATE) };

  render(
    <MemoryRouter>
      <section aria-label="List feedback">
        <TemplateReadFailure
          failure={failed(DESCRIBE_TEMPLATES)}
          resource="repository creation templates"
          onRetry={retry}
        />
      </section>
      <section aria-label="Exact feedback">
        <TemplateReadState
          prefix={prefix}
          state={{ kind: 'failed', failure: failed(DESCRIBE_TEMPLATES), refresh: retry }}
        />
      </section>
      <section aria-label="Choice feedback">
        <TemplateReadFailure failure={failed('ListRoles')} resource="IAM roles" onRetry={retry} />
      </section>
      <section aria-label="Dialog feedback">
        <TemplateActionFailure {...action} />
      </section>
      <section aria-label="Flash feedback">
        <Flashbar items={[templateActionFailureItem(action)]} />
      </section>
    </MemoryRouter>,
  );

  const contexts = [
    ['List feedback', DESCRIBE_TEMPLATES, 'The repository creation templates could not be read', true],
    ['Exact feedback', DESCRIBE_TEMPLATES, 'The repository creation template could not be read', true],
    ['Choice feedback', 'ListRoles', 'The IAM roles could not be read', true],
    ['Dialog feedback', UPDATE_TEMPLATE, 'Saving changes failed', false],
    ['Flash feedback', UPDATE_TEMPLATE, 'Saving changes failed', false],
  ] as const;
  for (const [name, operation, title, canRetry] of contexts) {
    const region = screen.getByRole('region', { name });
    const feedback = within(region);
    expect(feedback.getByText(example.title || title)).toBeVisible();
    expect(feedback.getByText(operation)).toBeVisible();
    if (example.reason) expect(region).toHaveTextContent(example.reason);
    if (example.recovery) expect(region).toHaveTextContent(example.recovery);
    if (example.connectionLink) {
      expect(feedback.getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
    }
    expect(Boolean(feedback.queryByRole('button', { name: 'Retry' }))).toBe(canRetry);
    expect(feedback.queryByText('Success')).toBeNull();
  }
  expect(templateActionFailureItem(action).type).toBe(
    example.title === 'Not implemented by the emulator' ? 'info' : 'error',
  );
});

it('keeps the missing write reason and list exit in the dialog', () => {
  render(
    <MemoryRouter>
      <TemplateActionFailure
        action="Deleting the template"
        failure={{
          kind: 'other',
          operation: 'DeleteRepositoryCreationTemplate',
          code: 'TemplateNotFoundException',
          message: 'The template is already gone.',
        }}
        missing
      />
    </MemoryRouter>,
  );

  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('DeleteRepositoryCreationTemplate');
  expect(alert).toHaveTextContent('TemplateNotFoundException: The template is already gone.');
  expect(within(alert).getByRole('link', { name: 'Back to repository creation templates' })).toHaveAttribute(
    'href',
    TEMPLATES_PATH,
  );
});
