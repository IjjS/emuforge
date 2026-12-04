import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { kmsKeyChoices } from '../../../components/kms-key-choices';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { createRepository } from '../create-api';
import { CREATE_REPOSITORY_PATH, REPOSITORIES_PATH } from '../paths';
import { createRepositoryInput, initialRepositoryForm, NAME_RULE } from '../repository-form';
import { CreateRepositoryPage } from './create-repository-page';

vi.mock('../create-api', async (original) => ({
  ...(await original<typeof import('../create-api')>()),
  createRepository: vi.fn(),
}));
vi.mock('../../../components/kms-key-choices', () => ({ kmsKeyChoices: vi.fn() }));

const create = vi.mocked(createRepository);
const endpoint = 'http://127.0.0.1:8306';
const connection: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9306, endpoint: 'https://127.0.0.1:9306' } },
};
const kmsKey = { id: 'team', aliases: ['alias/team'], arn: 'arn:aws:kms:us-east-1:000000000000:key/team' };

beforeEach(() => {
  create.mockReset();
  vi.mocked(kmsKeyChoices).mockReturnValue({
    key: ['test', 'kms'],
    endpoint,
    operation: 'ListKeys',
    readAgainOnOpen: true,
    read: () => Promise.resolve({ items: [kmsKey] }),
    optionOf: ({ arn, id }) => ({ value: arn, label: id }),
  });
});

function open() {
  const resources = vi.fn();
  const client = new QueryClient();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname, search } = useLocation();
    const showingForm = pathname === CREATE_REPOSITORY_PATH;
    const { pageFlash, shown } = useAreaFlash(pathname, showingForm ? 0 : 1, true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={pageFlash}>
              {shown?.items.map(({ key, item }) => (
                <div key={key} role="status">
                  {item.content}
                </div>
              ))}
              {showingForm && <CreateRepositoryPage connection={connection} params={{}} />}
              <output aria-label="Current address">{pathname + search}</output>
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const view = render(
    <MemoryRouter initialEntries={[CREATE_REPOSITORY_PATH]}>
      <QueryClientProvider client={client}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, resources };
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

function address() {
  return screen.getByLabelText('Current address');
}

function nameField() {
  return screen.getByRole('textbox', { name: 'Repository name' });
}

function enter(field: HTMLElement | undefined, value: string) {
  if (field === undefined) throw new Error('Expected a field to enter a value');
  fireEvent.change(field, { target: { value } });
}

function click(name: string) {
  fireEvent.click(button(name));
}

function submit() {
  click('Create repository');
}

it('opens with the sections and the name rule, names its resources, and sends no create', () => {
  const { resources } = open();

  expect(screen.getByRole('heading', { level: 1, name: 'Create repository' })).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
    'Repository',
    'Image tags',
    'Scanning',
    'Encryption',
    'Resource tags',
  ]);
  expect(nameField()).toHaveAccessibleDescription(NAME_RULE);
  expect(resources).toHaveBeenCalledWith({ word: 'repositories' });
  expect(create).not.toHaveBeenCalled();
});

it('focuses the missing name and sends nothing', () => {
  open();
  submit();

  expect(nameField()).toHaveFocus();
  expect(nameField()).toHaveAccessibleDescription(expect.stringContaining('Enter a name.'));
  expect(create).not.toHaveBeenCalled();
});

it('reports the failed name rule and keeps the constraint visible', () => {
  open();
  enter(nameField(), 'Team/app');
  submit();

  expect(nameField()).toHaveFocus();
  expect(nameField()).toHaveAccessibleDescription(expect.stringContaining('Use lower-case letters and digits'));
  expect(screen.getByText(NAME_RULE)).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it('focuses a failing filter row and sends nothing', () => {
  open();
  enter(nameField(), 'team/app');
  fireEvent.click(screen.getByRole('radio', { name: 'Immutable, with exclusions' }));
  click('Add exclusion filter');
  submit();

  const filter = screen.getByRole('textbox', { name: 'Exclusion filters Exclusion filter' });
  expect(filter).toHaveFocus();
  expect(filter).toHaveAccessibleDescription(expect.stringContaining('Use 1 to 128 characters.'));
  expect(create).not.toHaveBeenCalled();
});

it('focuses a failing tag row and sends nothing', () => {
  open();
  enter(nameField(), 'team/app');
  click('Add resource tag');
  submit();

  const tag = screen.getByRole('textbox', { name: 'Key' });
  expect(tag).toHaveFocus();
  expect(tag).toHaveAccessibleDescription('Enter a key.');
  expect(create).not.toHaveBeenCalled();
});

it('sends only one request while creating with the default settings and hands the result to the returned name', async () => {
  let resolve: (repository: Awaited<ReturnType<typeof createRepository>>) => void = () => undefined;
  const promise = new Promise<Awaited<ReturnType<typeof createRepository>>>((receive) => {
    resolve = receive;
  });
  create.mockReturnValue(promise);
  open();
  enter(nameField(), 'team/app');
  submit();

  expect(create).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    createRepositoryInput({ ...initialRepositoryForm, name: 'team/app' }),
    expect.any(AbortSignal),
  );
  expect(button('Create repository')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('Creating repository')).toBeInTheDocument();
  expect(nameField()).toBeDisabled();
  expect(screen.getByRole('radio', { name: 'Mutable' })).toBeDisabled();
  expect(screen.getByRole('radio', { name: 'AES-256' })).toBeDisabled();
  expect(button('Add resource tag')).toHaveAttribute('aria-disabled', 'true');

  submit();
  const form = nameField().closest('form');
  if (form === null) throw new Error('Expected the create form');
  fireEvent.submit(form);
  expect(create).toHaveBeenCalledTimes(1);
  await act(async () => {
    resolve({ repositoryName: 'returned/app' });
    await promise;
  });

  expect(address()).toHaveTextContent('/aws/ecr/repositories/detail?name=returned%2Fapp');
  expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Repository returned/app created.');
});

it('submits every part of the completed form', async () => {
  create.mockResolvedValue({ repositoryName: 'team/app' });
  const { container } = open();
  enter(nameField(), 'team/app');
  fireEvent.click(screen.getByRole('radio', { name: 'Immutable, with exclusions' }));
  click('Add exclusion filter');
  click('Add exclusion filter');
  const filters = screen.getAllByRole('textbox', { name: 'Exclusion filters Exclusion filter' });
  enter(filters[0], 'dev-*');
  enter(filters[1], 'rc.1');
  const wrapper = createWrapper(container);
  act(() => wrapper.findToggle()?.findNativeInput().click());
  fireEvent.click(screen.getByRole('radio', { name: 'KMS' }));
  const choice = wrapper.findSelect();
  if (choice === null) throw new Error('Expected the KMS key choice');
  act(() => choice.openDropdown());
  await waitFor(() => expect(choice.findDropdown().findOptionByValue(kmsKey.arn)).not.toBeNull());
  act(() => choice.selectOptionByValue(kmsKey.arn));
  click('Add resource tag');
  click('Add resource tag');
  const keys = screen.getAllByRole('textbox', { name: 'Key' });
  enter(keys[0], 'team');
  enter(screen.getAllByRole('textbox', { name: 'Value - optional' })[0], 'dev');
  enter(keys[1], 'stage');
  submit();

  expect(create).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    {
      repositoryName: 'team/app',
      imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
      imageTagMutabilityExclusionFilters: [
        { filterType: 'WILDCARD', filter: 'dev-*' },
        { filterType: 'WILDCARD', filter: 'rc.1' },
      ],
      imageScanningConfiguration: { scanOnPush: true },
      encryptionConfiguration: { encryptionType: 'KMS', kmsKey: kmsKey.arn },
      tags: [
        { Key: 'team', Value: 'dev' },
        { Key: 'stage', Value: '' },
      ],
    },
    expect.any(AbortSignal),
  );
  await waitFor(() => expect(address()).toHaveTextContent('/aws/ecr/repositories/detail'));
});

it.each([
  ['RepositoryAlreadyExistsException', 'The repository already exists.'],
  ['KmsException', 'The chosen key was disabled.'],
])('keeps the values and allows retry after %s', async (code, message) => {
  create.mockRejectedValue(new RequestError({ kind: 'other', operation: 'CreateRepository', code, message }));
  open();
  enter(nameField(), 'team/app');
  fireEvent.click(screen.getByRole('radio', { name: 'KMS' }));
  click('Add resource tag');
  enter(screen.getByRole('textbox', { name: 'Key' }), 'team');
  submit();

  expect(await screen.findByRole('alert')).toHaveTextContent('CreateRepository failed');
  expect(screen.getByRole('alert')).toHaveTextContent(code);
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(address()).toHaveTextContent(CREATE_REPOSITORY_PATH);
  expect(nameField()).toHaveValue('team/app');
  expect(screen.getByRole('radio', { name: 'KMS' })).toBeChecked();
  expect(screen.getByRole('textbox', { name: 'Key' })).toHaveValue('team');

  submit();
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[1]?.[1]).toEqual(create.mock.calls[0]?.[1]);
  await screen.findByRole('alert');
});

it('keeps the form and makes the create button unavailable when CreateRepository answers 501', async () => {
  create.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'CreateRepository' }));
  open();
  enter(nameField(), 'team/app');
  submit();

  expect(await screen.findByRole('alert')).toHaveTextContent('Not implemented by the emulator');
  expect(screen.getByRole('alert')).toHaveTextContent('CreateRepository');
  expect(nameField()).toHaveValue('team/app');
  expect(button('Create repository')).toBeDisabled();
  submit();
  const form = nameField().closest('form');
  if (form === null) throw new Error('Expected the create form');
  fireEvent.submit(form);
  expect(create).toHaveBeenCalledTimes(1);
});

it('cancels an untouched form without asking', () => {
  open();
  click('Cancel');

  expect(address()).toHaveTextContent(new RegExp(`^${REPOSITORIES_PATH}$`));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it('asks before discarding a changed form and restores focus when keeping it', async () => {
  open();
  enter(nameField(), 'team/app');
  act(() => button('Cancel').focus());
  click('Cancel');

  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Discard what you entered?')).toBeInTheDocument();
  click('Keep editing');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(nameField()).toHaveValue('team/app');
  await waitFor(() => expect(button('Cancel')).toHaveFocus());

  click('Cancel');
  const reopened = await screen.findByRole('dialog');
  fireEvent.click(within(reopened).getByRole('button', { name: 'Discard' }));
  expect(address()).toHaveTextContent(new RegExp(`^${REPOSITORIES_PATH}$`));
  expect(create).not.toHaveBeenCalled();
});
