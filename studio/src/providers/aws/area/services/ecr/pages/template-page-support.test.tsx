import {
  CreateRepositoryCreationTemplateCommand,
  DeleteRepositoryCreationTemplateCommand,
  DescribeRepositoryCreationTemplatesCommand,
  UpdateRepositoryCreationTemplateCommand,
  type ECRClient,
  type RepositoryCreationTemplate,
} from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaLayout } from '../../../area-layout';
import { TEMPLATES_PATH, templatePath } from '../template-paths';

type Command =
  | CreateRepositoryCreationTemplateCommand
  | DeleteRepositoryCreationTemplateCommand
  | DescribeRepositoryCreationTemplatesCommand
  | UpdateRepositoryCreationTemplateCommand;

export const ENDPOINT = 'http://127.0.0.1:8314';
export const OTHER_ENDPOINT = 'http://127.0.0.1:8315';
export const PREFIX = 'team/cache';
export const OTHER_PREFIX = 'team/other';
export const LIST_TITLE = 'Repository creation templates';
export const DETAIL_TITLE = 'Repository creation template';

type Send = (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
export const send = vi.fn<Send>();
export const sendOther = vi.fn<Send>();

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
  send.mockReset();
  sendOther.mockReset();
  vi.mocked(createAwsClient).mockImplementation((_client, { endpoint }) => {
    if (endpoint !== ENDPOINT && endpoint !== OTHER_ENDPOINT) throw new Error(`Unexpected endpoint: ${endpoint}`);
    return { send: endpoint === ENDPOINT ? send : sendOther } as unknown as ECRClient;
  });
});

afterEach(() => vi.unstubAllGlobals());

export function page(templates: RepositoryCreationTemplate[] = [], nextToken?: string) {
  return { repositoryCreationTemplates: templates, nextToken };
}

export function defer() {
  let resolve: (answer: unknown) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const pending = new Promise<unknown>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { pending, resolve, reject };
}

export function refused(name: string, message: string, status = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

export function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a Cloudscape control');
  return value;
}

export function openTemplates(path = TEMPLATES_PATH) {
  const client = new QueryClient();
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();
  const router = createMemoryRouter(
    [
      { path: '/', element: <h1>Home</h1> },
      { path: '/aws/*', element: <Area /> },
    ],
    { initialEntries: [path] },
  );
  let setTarget: (generation: number) => void = () => {};

  function Area() {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    const [generation, setGeneration] = useState(0);
    setTarget = setGeneration;
    const changes = visit.pathname === pathname ? visit.count : visit.count + 1;
    if (visit.pathname !== pathname) setVisit({ pathname, count: changes });

    return (
      <AreaLayout
        headerSelector="#top-bar"
        onPageTitle={onPageTitle}
        onContentTarget={onContentTarget}
        routeChanges={changes}
        targetGeneration={generation}
        connection={{ engineOrigin: generation === 0 ? ENDPOINT : OTHER_ENDPOINT, result: undefined }}
      />
    );
  }

  function QueryScope({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }

  const { container } = render(
    <QueryScope>
      <RouterProvider router={router} />
    </QueryScope>,
  );
  return {
    container,
    wrapper: createWrapper(container),
    router,
    onPageTitle,
    queryScope: QueryScope,
    navigate: (to: string) => act(async () => void (await router.navigate(to))),
    retarget: () => act(() => setTarget(1)),
  };
}

export async function notice() {
  const region = await screen.findByRole('region', { name: 'Local emulator notice' });
  expect(region).toBeVisible();
  expect(region).toHaveTextContent('These repository creation templates are in your local emulator');
}

export async function announced(text: string) {
  await waitFor(() => {
    expect(screen.getAllByRole('status').filter((status) => status.textContent?.includes(text))).toHaveLength(1);
  });
  const messages = screen.getByRole('list', { name: 'Notifications' });
  const items = within(messages).getAllByRole('listitem');
  expect(items).toHaveLength(1);
  expect(items[0]).toHaveTextContent(text);
  return messages;
}

export function openDetail() {
  return openTemplates(templatePath(PREFIX));
}
