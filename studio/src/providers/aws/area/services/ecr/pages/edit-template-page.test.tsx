import {
  DescribeRepositoryCreationTemplatesCommand,
  UpdateRepositoryCreationTemplateCommand,
} from '@aws-sdk/client-ecr';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import {
  ENDPOINT,
  HELD,
  KEY_ARN,
  NEXT_PREFIX,
  OTHER_KEY_ARN,
  OTHER_ROLE_ARN,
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
  applicationControl,
  required,
  reply,
  send,
  sendOther,
  storedRead,
  submitEdit,
  text,
  writeCalls,
} from '../components/template-form-support.test';
import type { StoredTemplate } from '../template-api';
import { editTemplatePath, TEMPLATES_PATH, templatePath } from '../template-paths';
import { useTemplate, useTemplatesListing } from '../template-queries';

const wildcard = (filter: string) => ({ filter, filterType: 'WILDCARD' });

async function open(template?: StoredTemplate) {
  if (template !== undefined) send.mockResolvedValueOnce(reply(template));
  const app = openForm({ edit: true });
  await screen.findByRole('button', { name: 'Save changes' });
  return app;
}

const save = () => button('Save changes');
const flash = () => screen.findByRole('status', { name: 'Action result' });

const irregular = {
  ...HELD,
  resourceTags: [
    { Key: 'same', Value: 'first' },
    { Key: 'same', Value: '' },
    { Key: '', Value: 'third' },
  ],
};

it('starts with an exact fresh read and initializes all fields, including repeated applications and irregular tags', async () => {
  const pending = defer<unknown>();
  send.mockReturnValueOnce(pending.pending);
  const app = openForm({ edit: true });
  expect(screen.getByRole('heading', { level: 1, name: 'Edit repository creation template' })).toBeVisible();
  expect(screen.getByText('Loading repository creation template')).toBeVisible();
  expect(app.resources).toHaveBeenCalledWith({ word: 'repository creation templates' });
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({ prefixes: [PREFIX] });
  expect(send.mock.calls[0]?.[1].abortSignal).toBeInstanceOf(AbortSignal);
  await act(async () => pending.resolve(reply(irregular)));
  await screen.findByRole('button', { name: 'Save changes' });
  expect(save()).toBeDisabled();
  expect(text('Description')).toHaveValue(HELD.description);
  expect(text('Repository policy')).toHaveValue(HELD.repositoryPolicy);
  expect(text('Lifecycle policy')).toHaveValue(HELD.lifecyclePolicy);
  expect(text('Filter')).toHaveValue('held-*');
  expect(applicationControl('CREATE_ON_PUSH')).toBeChecked();
  expect(applicationControl('REPLICATION')).toBeChecked();
  expect(applicationControl('PULL_THROUGH_CACHE')).not.toBeChecked();
  expect(screen.getByText('CREATE_ON_PUSH, REPLICATION, REPLICATION')).toBeVisible();
  expect(app.select('Custom role').findTrigger().getElement()).toHaveTextContent(ROLE_ARN);
  expect(app.select('KMS key').findTrigger().getElement()).toHaveTextContent(KEY_ARN);
  expect(app.radio('Encryption', 'KMS')).toBeChecked();
  expect(app.radio('Image tag mutability', 'IMMUTABLE')).toBeChecked();
  expect(screen.getAllByRole<HTMLInputElement>('textbox', { name: 'Key' }).map(({ value }) => value)).toEqual([
    'same',
    'same',
    '',
  ]);
  expect(
    screen.getAllByRole<HTMLInputElement>('textbox', { name: 'Value - optional' }).map(({ value }) => value),
  ).toEqual(['first', '', 'third']);
  expect(writeCalls()).toHaveLength(0);
});

it.each([
  { prefix: 'UPPER/path', rows: [], read: false },
  { prefix: PREFIX, rows: [], read: true },
  { prefix: `${PREFIX}/`, rows: [HELD], read: true },
])('offers the list and no write for missing or invalid $prefix', async ({ prefix, rows, read }) => {
  send.mockResolvedValueOnce(reply(...rows));
  openForm({ edit: true, prefix });
  const back = await screen.findByRole('link', { name: 'Back to repository creation templates' });
  expect(back).toHaveAttribute('href', TEMPLATES_PATH);
  expect(screen.getByText(/not found/)).toHaveTextContent(`Repository creation template ${prefix} not found`);
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(read ? 1 : 0);
});

it('shows the read operation and reason, and Retry starts an exact fresh read', async () => {
  send.mockRejectedValueOnce(failed('AccessDeniedException', 'Cannot describe this prefix.'));
  openForm({ edit: true });
  expect(await screen.findByText(/Cannot describe this prefix/)).toHaveTextContent(
    'DescribeRepositoryCreationTemplates',
  );
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  fireEvent.click(button('Retry'));
  await screen.findByRole('button', { name: 'Save changes' });
  expect(send.mock.calls.map(([command]) => command.input)).toEqual([{ prefixes: [PREFIX] }, { prefixes: [PREFIX] }]);
  expect(writeCalls()).toHaveLength(0);
});

type App = Awaited<ReturnType<typeof open>>;
type FormChange = (app: App) => void | Promise<void>;

function setMode(app: App, mode: string) {
  fireEvent.click(app.radio('Image tag mutability', mode));
}
function setEncryption(app: App, type: string) {
  fireEvent.click(app.radio('Encryption', type));
}
function replaceTag(index: number, key: string, value: string) {
  change(required(screen.getAllByRole('textbox', { name: 'Key' })[index]), key);
  change(required(screen.getAllByRole('textbox', { name: 'Value - optional' })[index]), value);
}

const members: { name: string; change: FormChange; restore: FormChange; expected: Record<string, unknown> }[] = [
  {
    name: 'description',
    change: () => {
      enter('Description', ' updated ');
    },
    restore: () => {
      enter('Description', HELD.description);
    },
    expected: { description: ' updated ' },
  },
  {
    name: 'repository policy',
    change: () => {
      enter('Repository policy', '  non-JSON\npolicy  ');
    },
    restore: () => {
      enter('Repository policy', HELD.repositoryPolicy);
    },
    expected: { repositoryPolicy: '  non-JSON\npolicy  ' },
  },
  {
    name: 'lifecycle policy',
    change: () => {
      enter('Lifecycle policy', ' updated\nlifecycle ');
    },
    restore: () => {
      enter('Lifecycle policy', HELD.lifecyclePolicy);
    },
    expected: { lifecyclePolicy: ' updated\nlifecycle ' },
  },
  {
    name: 'applied for',
    change: (app) => {
      app.check('PULL_THROUGH_CACHE');
    },
    restore: (app) => {
      app.check('PULL_THROUGH_CACHE');
    },
    expected: { appliedFor: ['REPLICATION', 'PULL_THROUGH_CACHE', 'CREATE_ON_PUSH'] },
  },
  {
    name: 'role',
    change: (app) => app.choose('Custom role', OTHER_ROLE_ARN),
    restore: (app) => app.choose('Custom role', ROLE_ARN),
    expected: { customRoleArn: OTHER_ROLE_ARN },
  },
  {
    name: 'key',
    change: (app) => app.choose('KMS key', OTHER_KEY_ARN),
    restore: (app) => app.choose('KMS key', KEY_ARN),
    expected: { encryptionConfiguration: { encryptionType: 'KMS', kmsKey: OTHER_KEY_ARN } },
  },
  {
    name: 'encryption type',
    change: (app) => setEncryption(app, 'AES256'),
    restore: (app) => setEncryption(app, 'KMS'),
    expected: { encryptionConfiguration: { encryptionType: 'AES256' } },
  },
  {
    name: 'mode',
    change: (app) => setMode(app, 'MUTABLE_WITH_EXCLUSION'),
    restore: (app) => setMode(app, 'IMMUTABLE'),
    expected: { imageTagMutability: 'MUTABLE_WITH_EXCLUSION' },
  },
  {
    name: 'filters',
    change: () => {
      enter('Filter', 'a.*');
    },
    restore: () => {
      enter('Filter', 'held-*');
    },
    expected: { imageTagMutabilityExclusionFilters: [wildcard('a.*')] },
  },
  {
    name: 'tags',
    change: () => {
      replaceTag(0, 'Newest', 'one');
      replaceTag(1, 'Oldest', '');
    },
    restore: () => {
      replaceTag(0, 'Team', 'Local');
      replaceTag(1, 'Empty', '');
    },
    expected: {
      resourceTags: [
        { Key: 'Newest', Value: 'one' },
        { Key: 'Oldest', Value: '' },
      ],
    },
  },
];

it.each(members)('restores $name to a clean state', async ({ change: changeMember, restore }) => {
  const app = await open();
  await changeMember(app);
  expect(save()).not.toBeDisabled();
  await restore(app);
  expect(save()).toBeDisabled();
  submitEdit();
  expect(writeCalls()).toHaveLength(0);
});

it.each(members)('replaces only $name', async ({ change: changeMember, expected }) => {
  const app = await open();
  await changeMember(app);
  submitEdit();
  await flash();
  expectWrite({ prefix: PREFIX, ...expected });
});

it('changes every member together and sends one replacement per member', async () => {
  const app = await open();
  const changes = members.filter(({ name }) => name !== 'encryption type');
  for (const { change: apply } of changes) await apply(app);
  submitEdit();
  await flash();
  expectWrite(Object.assign({ prefix: PREFIX }, ...changes.map(({ expected }) => expected)));
});

it.each([
  {
    name: 'description',
    change: () => {
      enter('Description', '');
    },
    expected: { description: '' },
  },
  {
    name: 'repository policy',
    change: () => {
      enter('Repository policy', '');
    },
    expected: { repositoryPolicy: '' },
  },
  {
    name: 'lifecycle policy',
    change: () => {
      enter('Lifecycle policy', '');
    },
    expected: { lifecyclePolicy: '' },
  },
  { name: 'role', change: (app: App) => app.choose('Custom role', ''), expected: { customRoleArn: '' } },
  {
    name: 'key',
    change: (app: App) => app.choose('KMS key', ''),
    expected: { encryptionConfiguration: { encryptionType: 'KMS' } },
  },
  {
    name: 'applications',
    change: (app: App) => {
      app.check('REPLICATION');
      app.check('CREATE_ON_PUSH');
    },
    expected: { appliedFor: [] },
  },
  {
    name: 'tags',
    change: () => {
      fireEvent.click(button('Remove tag 2'));
      fireEvent.click(button('Remove tag 1'));
    },
    expected: { resourceTags: [] },
  },
])('clears $name with the required representation', async ({ change: clear, expected }) => {
  const app = await open();
  await clear(app);
  submitEdit();
  await flash();
  expectWrite({ prefix: PREFIX, ...expected });
});

it.each([{}, { repositoryPolicy: '', lifecyclePolicy: '', description: '' }])(
  'preserves held duplicate applications, irregular tags, unlisted ARNs and untouched or restored blank members (%j)',
  async (blank) => {
    const template = { ...irregular, ...blank, customRoleArn: ROLE_ARN + '/absent' };
    const app = await open(template);
    app.check('REPLICATION');
    app.check('REPLICATION');
    for (const [label, value] of [
      ['Description', template.description ?? ''],
      ['Repository policy', template.repositoryPolicy ?? ''],
      ['Lifecycle policy', template.lifecyclePolicy ?? ''],
    ] as const) {
      enter(label, 'temporary');
      enter(label, value);
    }
    expect(save()).toBeDisabled();
    enter('Description', 'new');
    submitEdit();
    await flash();
    expectWrite({ prefix: PREFIX, description: 'new' });
  },
);

it('restores actual absent fields and does not replace them on another change', async () => {
  await open({ prefix: PREFIX, description: '' });
  for (const label of ['Lifecycle policy', 'Repository policy']) {
    enter(label, 'change');
    enter(label, '');
  }
  expect(save()).toBeDisabled();
  enter('Description', 'new');
  submitEdit();
  await flash();
  expectWrite({ prefix: PREFIX, description: 'new' });
});

it('requires every invalid held tag to be corrected before replacing the list', async () => {
  await open(irregular);
  replaceTag(0, 'same', 'updated');
  submitEdit();
  expect(writeCalls()).toHaveLength(0);
  expect(screen.getAllByRole('textbox', { name: 'Key' })[1]).toHaveFocus();
  expect(screen.getByText('This key is already used.')).toBeVisible();
  expect(screen.getByText('Enter a key.')).toBeVisible();
  replaceTag(1, 'second', '');
  replaceTag(2, 'third', 'third');
  submitEdit();
  await flash();
  expectWrite({
    prefix: PREFIX,
    resourceTags: [
      { Key: 'same', Value: 'updated' },
      { Key: 'second', Value: '' },
      { Key: 'third', Value: 'third' },
    ],
  });
});

it.each([false, true])('changes AES256 to KMS as one member (key selected %s)', async (keySelected) => {
  const app = await open({ ...HELD, encryptionConfiguration: { encryptionType: 'AES256' } });
  setEncryption(app, 'KMS');
  if (keySelected) await app.choose('KMS key', OTHER_KEY_ARN);
  submitEdit();
  await flash();
  expectWrite({
    prefix: PREFIX,
    encryptionConfiguration: { encryptionType: 'KMS', ...(keySelected && { kmsKey: OTHER_KEY_ARN }) },
  });
});

it.each(['MUTABLE', 'IMMUTABLE'] as const)(
  'adds then restores absence, then adds filters in plain mode %s',
  async (mode) => {
    await open({ prefix: PREFIX, imageTagMutability: mode });
    fireEvent.click(button('Add filter'));
    enter('Filter', 'new*');
    fireEvent.click(button('Remove filter 1'));
    expect(save()).toBeDisabled();
    fireEvent.click(button('Add filter'));
    enter('Filter', 'new*');
    submitEdit();
    await flash();
    expectWrite({ prefix: PREFIX, imageTagMutabilityExclusionFilters: [wildcard('new*')] });
  },
);

it.each(['MUTABLE', 'IMMUTABLE'] as const)('replaces held filters in plain mode %s', async (mode) => {
  await open({ ...HELD, imageTagMutability: mode });
  enter('Filter', '*');
  submitEdit();
  await flash();
  expectWrite({ prefix: PREFIX, imageTagMutabilityExclusionFilters: [wildcard('*')] });
});

it.each(['MUTABLE_WITH_EXCLUSION', 'IMMUTABLE_WITH_EXCLUSION'])(
  'requires rows on entry to %s and sends both changed members',
  async (mode) => {
    const app = await open({ prefix: PREFIX });
    setMode(app, mode);
    submitEdit();
    expect(screen.getByText('Add a filter.')).toBeVisible();
    expect(button('Add filter')).toHaveFocus();
    expect(writeCalls()).toHaveLength(0);
    fireEvent.click(button('Add filter'));
    enter('Filter', 'release-*');
    submitEdit();
    await flash();
    expectWrite({
      prefix: PREFIX,
      imageTagMutability: mode,
      imageTagMutabilityExclusionFilters: [wildcard('release-*')],
    });
  },
);

it('blocks removing all held filters even in a plain mode', async () => {
  await open();
  fireEvent.click(button('Remove filter 1'));
  submitEdit();
  expect(screen.getByText('Replace the stored filters with at least one filter.')).toBeVisible();
  expect(button('Add filter')).toHaveFocus();
  expect(writeCalls()).toHaveLength(0);
});

it.each(['clean', 'restored', 'Keep editing', 'Escape', 'Close'])(
  'cancels with expected draft and focus for %s',
  async (action) => {
    await open();
    if (action !== 'clean') enter('Description', 'draft');
    if (action === 'restored') enter('Description', HELD.description);
    fireEvent.click(button('Cancel'));
    if (action === 'clean' || action === 'restored') {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } else {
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
      expect(text('Description')).toHaveValue('draft');
      fireEvent.click(button('Cancel'));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    }
    await waitFor(() => expect(address().textContent).toBe(templatePath(PREFIX)));
    expect(writeCalls()).toHaveLength(0);
  },
);

it.each([
  [failed('TemplateNotFoundException', 'Template was removed.'), 'Template was removed.', true],
  [failed('AccessDeniedException', 'IAM denied the update.'), 'IAM denied the update.', false],
  [new TypeError('failed to fetch'), 'Check the engine connection.', false],
  [failed('EmulatorUnavailable', 'Emulator is offline.', 502), 'Check the emulator in Connection status.', false],
  [failed('NotImplemented', 'Unavailable', 501), 'Not implemented by the emulator', false],
] as const)('announces a failed update and holds the draft for %j', async (failure, message, missing) => {
  await open();
  send.mockRejectedValueOnce(failure);
  enter('Description', 'draft');
  submitEdit();
  const result = await flash();
  expect(result).toHaveTextContent('UpdateRepositoryCreationTemplate');
  expect(result).toHaveTextContent(message);
  expect(result).not.toHaveTextContent('Updated template');
  const back = within(result).queryByRole('link', { name: 'Back to repository creation templates' });
  if (missing) expect(back).toHaveAttribute('href', TEMPLATES_PATH);
  else expect(back).not.toBeInTheDocument();
  expect(address().textContent).toBe(editTemplatePath(PREFIX));
  expect(text('Description')).toHaveValue('draft');
  if (message === 'Not implemented by the emulator') {
    expect(save()).toBeDisabled();
    submitEdit();
  }
  expectWrite({ prefix: PREFIX, description: 'draft' });
});

it.each(['depart', 'prefix', 'target'])(
  'blocks a second pending Save and ignores completion after changing %s',
  async (departure) => {
    const app = await open();
    const late = defer<unknown>();
    const next = { prefix: departure === 'target' ? PREFIX : NEXT_PREFIX, description: 'Fresh draft' };
    send.mockReturnValueOnce(late.pending).mockResolvedValueOnce(reply(next));
    sendOther.mockResolvedValueOnce(reply(next));
    enter('Description', 'draft');
    const submit = save();
    submit.focus();
    submitEdit();
    expect(submit).toHaveFocus();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(required(submit.closest('form')));
    expectWrite({ prefix: PREFIX, description: 'draft' });
    if (departure === 'target') app.retarget();
    else
      fireEvent.click(
        screen.getByRole('link', { name: departure === 'depart' ? 'Leave form' : 'Edit another prefix' }),
      );
    if (departure !== 'depart') {
      await screen.findByDisplayValue('Fresh draft');
      expect(save()).toBeDisabled();
    }
    expect(writeCalls()[0]?.[1].abortSignal.aborted).toBe(true);
    await act(async () => late.resolve({ repositoryCreationTemplate: HELD }));
    expect(screen.queryByRole('status', { name: 'Action result' })).not.toBeInTheDocument();
    expect(address().textContent).toBe(departure === 'depart' ? '/other' : editTemplatePath(next.prefix));
  },
);

it.each(['old first', 'new first', 'new fails'])(
  'hands over one update to the encoded prefix when exact reads resolve %s',
  async (order) => {
    const oldExact = defer<unknown>();
    const oldList = defer<unknown>();
    const newExact = defer<unknown>();
    let read = false;
    let saved = false;
    send.mockImplementation((command) => {
      if (command instanceof UpdateRepositoryCreationTemplateCommand) {
        saved = true;
        return Promise.resolve({ repositoryCreationTemplate: { prefix: PREFIX, description: 'new' } });
      }
      if (storedRead(command) === PREFIX) {
        if (!read) {
          read = true;
          return Promise.resolve(reply(HELD));
        }
        return saved ? newExact.pending : oldExact.pending;
      }
      return oldList.pending;
    });
    const app = openForm({ edit: true, observeDestination: true });
    await screen.findByRole('button', { name: 'Save changes' });
    const observers = renderHook(
      () => ({ list: useTemplatesListing(ENDPOINT), exact: useTemplate(ENDPOINT, PREFIX) }),
      { wrapper: ({ children }) => <QueryClientProvider client={app.client}>{children}</QueryClientProvider> },
    );
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    enter('Description', 'new');
    submitEdit();
    const result = await flash();
    expect(result).toHaveTextContent(`Updated template ${PREFIX}.`);
    expect(address().textContent).toBe(templatePath(PREFIX));
    expect(address().textContent).toContain('team%2Fcache');
    expect(screen.queryByRole('heading', { name: 'Edit repository creation template' })).not.toBeInTheDocument();
    const exactReads = () => send.mock.calls.filter(([command]) => storedRead(command) === PREFIX);
    const list = send.mock.calls.find(
      ([command]) => command instanceof DescribeRepositoryCreationTemplatesCommand && command.input.maxResults === 25,
    );
    await waitFor(() => expect(exactReads()).toHaveLength(3));
    expect(exactReads()[1]?.[1].abortSignal.aborted).toBe(true);
    expect(list?.[1].abortSignal.aborted).toBe(true);
    const finishOld = () =>
      act(async () => {
        oldExact.resolve(reply());
        oldList.resolve(reply({ prefix: 'old' }));
      });
    if (order === 'old first') await finishOld();
    await act(async () => {
      if (order === 'new fails') newExact.reject(failed('AccessDeniedException', 'Cannot read detail.'));
      else newExact.resolve(reply({ prefix: PREFIX, description: 'new' }));
    });
    if (order !== 'old first') await finishOld();
    await waitFor(() =>
      expect(screen.getByLabelText('Detail result')).toHaveTextContent(order === 'new fails' ? 'failed' : 'new'),
    );
    expect(observers.result.current.exact.kind).toBe('loading');
    expect(screen.getAllByRole('status', { name: 'Action result' })).toEqual([result]);
    const invalidated = app.client
      .getQueryCache()
      .getAll()
      .filter(({ state }) => state.isInvalidated);
    expect(invalidated.some(({ queryKey }) => queryKey.includes('list'))).toBe(true);
    expect(invalidated.some(({ queryKey, state }) => queryKey.includes(PREFIX) && state.status === 'pending')).toBe(
      true,
    );
  },
);
