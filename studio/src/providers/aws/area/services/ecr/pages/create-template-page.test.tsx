import {
  CreateRepositoryCreationTemplateCommand,
  DescribeRepositoryCreationTemplatesCommand,
} from '@aws-sdk/client-ecr';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import {
  ENDPOINT,
  KEY_ARN,
  PREFIX,
  ROLE_ARN,
  address,
  button,
  change,
  defer,
  enter,
  expectWrite,
  failed,
  openForm,
  reply,
  send,
  storedRead,
  submitCreate,
  text,
  writeCalls,
} from '../components/template-form-test-support';
import { CREATE_TEMPLATE_PATH, TEMPLATES_PATH } from '../template-paths';
import { useTemplate, useTemplatesListing } from '../template-queries';

const applications = ['REPLICATION', 'PULL_THROUGH_CACHE', 'CREATE_ON_PUSH'];

it('starts empty and creates from the prefix alone, announcing the returned prefix on the list', async () => {
  const { check, radio, resources } = openForm();
  expect(screen.getByRole('heading', { level: 1, name: 'Create repository creation template' })).toBeVisible();
  expect(resources).toHaveBeenCalledWith({ word: 'repository creation templates' });
  expect(radio('Encryption', 'AES256')).toBeChecked();
  expect(radio('Image tag mutability', 'MUTABLE')).toBeChecked();
  for (const application of applications) expect(screen.getByRole('checkbox', { name: application })).not.toBeChecked();
  check('REPLICATION');
  check('REPLICATION');
  enter('Prefix', `${PREFIX}/`);
  submitCreate();
  await waitFor(() => expect(address()).toHaveTextContent(TEMPLATES_PATH));
  expect(address().textContent).toBe(TEMPLATES_PATH);
  expect(screen.getByRole('status', { name: 'Action result' })).toHaveTextContent(`Created template ${PREFIX}.`);
  expectWrite({ prefix: `${PREFIX}/`, appliedFor: [] });
});

it.each([...applications.map((application) => [application]), applications].map((selection) => ({ selection })))(
  'sends the selected application membership $selection',
  async ({ selection }) => {
    const { check } = openForm();
    enter('Prefix', PREFIX);
    for (const application of [...selection].reverse()) check(application);
    submitCreate();
    await screen.findByRole('status', { name: 'Action result' });
    expectWrite({ prefix: PREFIX, appliedFor: selection });
  },
);

type App = ReturnType<typeof openForm>;
const wildcard = (filter: string) => ({ filter, filterType: 'WILDCARD' });
const raw = '  not JSON\nsecond line  ';

function tag(key: string, value: string) {
  fireEvent.click(button('Add tag'));
  change(screen.getAllByRole('textbox', { name: 'Key' }).at(-1)!, key);
  change(screen.getAllByRole('textbox', { name: 'Value - optional' }).at(-1)!, value);
}

function filter(app: App, mode: string) {
  fireEvent.click(app.radio('Image tag mutability', mode));
  fireEvent.click(button('Add filter'));
  enter('Filter', 'release-*');
}

const optionals: { name: string; apply: (app: App) => void | Promise<void>; members: Record<string, unknown> }[] = [
  {
    name: 'description',
    apply: () => {
      enter('Description', '  literal  ');
    },
    members: { description: '  literal  ' },
  },
  {
    name: 'repository policy',
    apply: () => {
      enter('Repository policy', raw);
    },
    members: { repositoryPolicy: raw },
  },
  {
    name: 'lifecycle policy',
    apply: () => {
      enter('Lifecycle policy', raw);
    },
    members: { lifecyclePolicy: raw },
  },
  { name: 'role', apply: (app) => app.choose('Custom role', ROLE_ARN), members: { customRoleArn: ROLE_ARN } },
  {
    name: 'tags',
    apply: () => {
      tag('Z', 'first');
      tag('A', '');
    },
    members: {
      resourceTags: [
        { Key: 'Z', Value: 'first' },
        { Key: 'A', Value: '' },
      ],
    },
  },
  {
    name: 'KMS without a key',
    apply: (app) => {
      fireEvent.click(app.radio('Encryption', 'KMS'));
    },
    members: { encryptionConfiguration: { encryptionType: 'KMS' } },
  },
  {
    name: 'KMS with a key',
    apply: async (app) => {
      fireEvent.click(app.radio('Encryption', 'KMS'));
      await app.choose('KMS key', KEY_ARN);
    },
    members: { encryptionConfiguration: { encryptionType: 'KMS', kmsKey: KEY_ARN } },
  },
  {
    name: 'IMMUTABLE',
    apply: (app) => {
      fireEvent.click(app.radio('Image tag mutability', 'IMMUTABLE'));
    },
    members: { imageTagMutability: 'IMMUTABLE' },
  },
  ...['MUTABLE_WITH_EXCLUSION', 'IMMUTABLE_WITH_EXCLUSION'].map((mode) => ({
    name: mode,
    apply: (app: App) => filter(app, mode),
    members: { imageTagMutability: mode, imageTagMutabilityExclusionFilters: [wildcard('release-*')] },
  })),
];

it.each(optionals)('adds $name without default siblings', async ({ apply, members }) => {
  const app = openForm();
  enter('Prefix', PREFIX);
  await apply(app);
  submitCreate();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({ prefix: PREFIX, appliedFor: [], ...members });
});

it('combines all optional settings with applications, ordered rows and literal policy text', async () => {
  const app = openForm();
  enter('Prefix', PREFIX);
  for (const application of applications) app.check(application);
  const chosen = optionals.filter(
    ({ name }) => !['KMS without a key', 'IMMUTABLE', 'MUTABLE_WITH_EXCLUSION'].includes(name),
  );
  for (const { apply } of chosen) await apply(app);
  submitCreate();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite(Object.assign({ prefix: PREFIX, appliedFor: applications }, ...chosen.map(({ members }) => members)));
});

it.each(['MUTABLE', 'IMMUTABLE'])('disables and omits filters after returning to %s', async (mode) => {
  const app = openForm();
  enter('Prefix', PREFIX);
  filter(app, 'MUTABLE_WITH_EXCLUSION');
  fireEvent.click(app.radio('Image tag mutability', mode));
  expect(text('Filter')).toBeDisabled();
  expect(button('Add filter')).toHaveAttribute('aria-disabled', 'true');
  submitCreate();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({ prefix: PREFIX, appliedFor: [], ...(mode === 'IMMUTABLE' && { imageTagMutability: mode }) });
});

it('omits restored optional settings', async () => {
  const app = openForm();
  enter('Prefix', PREFIX);
  for (const { apply } of optionals.slice(0, 5)) await apply(app);
  for (const label of ['Description', 'Repository policy', 'Lifecycle policy']) enter(label, '');
  await app.choose('Custom role', '');
  fireEvent.click(button('Remove tag 2'));
  fireEvent.click(button('Remove tag 1'));
  fireEvent.click(app.radio('Encryption', 'KMS'));
  await app.choose('KMS key', KEY_ARN);
  fireEvent.click(app.radio('Encryption', 'AES256'));
  filter(app, 'MUTABLE_WITH_EXCLUSION');
  fireEvent.click(button('Remove filter 1'));
  fireEvent.click(app.radio('Image tag mutability', 'MUTABLE'));
  submitCreate();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({ prefix: PREFIX, appliedFor: [] });
});

it.each([false, true])('cancels clean or restored input (%s) without confirmation or write', (restored) => {
  openForm();
  if (restored) {
    enter('Description', 'draft');
    enter('Description', '');
  }
  fireEvent.click(button('Cancel'));
  expect(address().textContent).toBe(TEMPLATES_PATH);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(writeCalls()).toHaveLength(0);
});

it.each([
  ['text', 'Keep editing'],
  ['choice', 'Escape'],
  ['row', 'Close'],
] as const)('confirms a changed %s, keeps the draft on %s and discards only on Discard', async (kind, action) => {
  const app = openForm();
  if (kind === 'text') enter('Description', 'draft');
  if (kind === 'choice') app.check('REPLICATION');
  if (kind === 'row') fireEvent.click(button('Add tag'));
  fireEvent.click(button('Cancel'));
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  if (action === 'Escape') {
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Keep editing' }), {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
    });
  } else {
    fireEvent.click(within(dialog).getByRole('button', { name: action }));
  }
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(button('Cancel')).toHaveFocus();
  if (kind === 'text') expect(text('Description')).toHaveValue('draft');
  if (kind === 'choice') expect(screen.getByRole('checkbox', { name: 'REPLICATION' })).toBeChecked();
  if (kind === 'row') expect(button('Remove tag 1')).toBeVisible();
  fireEvent.click(button('Cancel'));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(address().textContent).toBe(TEMPLATES_PATH));
  expect(writeCalls()).toHaveLength(0);
});

it.each([
  [failed('TemplateAlreadyExistsException', 'Prefix already stored.'), 'Prefix already stored.'],
  [failed('AccessDeniedException', 'IAM denied creation.'), 'IAM denied creation.'],
  [new TypeError('failed to fetch'), 'Check the engine connection.'],
  [failed('EmulatorUnavailable', 'Emulator is offline.', 502), 'Check the emulator in Connection status.'],
  [failed('NotImplemented', 'Unavailable', 501), 'Not implemented by the emulator'],
])('announces a rejected Create and retains the draft, including %s', async (failure, message) => {
  send.mockRejectedValueOnce(failure);
  openForm();
  enter('Prefix', PREFIX);
  enter('Description', 'draft');
  submitCreate();
  const result = await screen.findByRole('status', { name: 'Action result' });
  expect(result).toHaveTextContent('CreateRepositoryCreationTemplate');
  expect(result).toHaveTextContent(message);
  expect(result).not.toHaveTextContent('Created template');
  expect(address().textContent).toBe(CREATE_TEMPLATE_PATH);
  expect(text('Description')).toHaveValue('draft');
  if (message === 'Not implemented by the emulator') {
    expect(button('Create template')).toHaveAttribute('aria-disabled', 'true');
    submitCreate();
  }
  expectWrite({ prefix: PREFIX, appliedFor: [], description: 'draft' });
});

it.each(['leave', 'retarget'])(
  'keeps focus and allows one pending Create, then drops the answer after %s',
  async (departure) => {
    const late = defer<unknown>();
    send.mockReturnValueOnce(late.pending);
    const app = openForm();
    enter('Prefix', PREFIX);
    const submit = button('Create template');
    submit.focus();
    submitCreate();
    expect(submit).toHaveFocus();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(submit.closest('form')!);
    expectWrite({ prefix: PREFIX, appliedFor: [] });
    if (departure === 'retarget') {
      app.retarget();
      expect(text('Prefix')).toHaveValue('');
    } else {
      fireEvent.click(screen.getByRole('link', { name: 'Leave form' }));
    }
    expect(writeCalls()[0]?.[1].abortSignal.aborted).toBe(true);
    await act(async () => late.resolve({ repositoryCreationTemplate: { prefix: PREFIX } }));
    expect(screen.queryByRole('status', { name: 'Action result' })).not.toBeInTheDocument();
    expect(address().textContent).toBe(departure === 'retarget' ? CREATE_TEMPLATE_PATH : '/other');
  },
);

it.each(['old first', 'new first', 'new fails'])(
  'hands over the canonical prefix with list reads resolving %s',
  async (order) => {
    const oldList = defer<unknown>();
    const oldExact = defer<unknown>();
    const newList = defer<unknown>();
    let created = false;
    send.mockImplementation((command) => {
      if (command instanceof CreateRepositoryCreationTemplateCommand) {
        created = true;
        return Promise.resolve({ repositoryCreationTemplate: { prefix: PREFIX } });
      }
      if (storedRead(command) === PREFIX) return oldExact.pending;
      if (storedRead(command) === `${PREFIX}/`) return Promise.resolve(reply({ prefix: PREFIX }));
      return created ? newList.pending : oldList.pending;
    });
    const app = openForm({ observeDestination: true });
    renderHook(
      () => ({
        list: useTemplatesListing(ENDPOINT),
        exact: useTemplate(ENDPOINT, PREFIX),
        submitted: useTemplate(ENDPOINT, `${PREFIX}/`),
      }),
      { wrapper: ({ children }) => <QueryClientProvider client={app.client}>{children}</QueryClientProvider> },
    );
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    enter('Prefix', `${PREFIX}/`);
    submitCreate();
    const flash = await screen.findByRole('status', { name: 'Action result' });
    expect(flash).toHaveTextContent(`Created template ${PREFIX}.`);
    expect(address().textContent).toBe(TEMPLATES_PATH);
    const exact = send.mock.calls.find(([command]) => storedRead(command) === PREFIX);
    const submitted = send.mock.calls.find(([command]) => storedRead(command) === `${PREFIX}/`);
    const lists = send.mock.calls.filter(
      ([command]) => command instanceof DescribeRepositoryCreationTemplatesCommand && command.input.maxResults === 25,
    );
    expect(exact?.[1].abortSignal.aborted).toBe(true);
    expect(submitted?.[1].abortSignal.aborted).toBe(false);
    expect(lists[0]?.[1].abortSignal.aborted).toBe(true);
    expect(lists).toHaveLength(2);
    const finishOld = () =>
      act(async () => {
        oldList.resolve(reply({ prefix: 'old' }));
        oldExact.resolve(reply());
      });
    if (order === 'old first') await finishOld();
    await act(async () => {
      newList.resolve(
        order === 'new fails'
          ? Promise.reject(failed('AccessDeniedException', 'Cannot list.'))
          : reply({ prefix: PREFIX }),
      );
    });
    if (order !== 'old first') await finishOld();
    await waitFor(() =>
      expect(screen.getByLabelText('List result')).toHaveTextContent(order === 'new fails' ? 'Read failed' : PREFIX),
    );
    expect(screen.getAllByRole('status', { name: 'Action result' })).toEqual([flash]);
    expect(
      app.client
        .getQueryCache()
        .getAll()
        .find(({ queryKey }) => queryKey.includes(PREFIX))?.state.isInvalidated,
    ).toBe(true);
  },
);
