import { fireEvent, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import {
  DESCRIPTION_RULE,
  EDIT_FILTER_RULE,
  FILTER_RULE,
  LIFECYCLE_POLICY_RULE,
  PREFIX_RULE,
  REPOSITORY_POLICY_RULE,
} from '../template-form';
import {
  HELD,
  PREFIX,
  button,
  change,
  enter,
  expectWrite,
  openForm,
  applicationControl,
  required,
  reply,
  send,
  submitCreate,
  submitEdit,
  text,
  texts,
  writeCalls,
} from './template-form-support.test';

async function open(edit: boolean) {
  const app = openForm({ edit });
  if (edit) await screen.findByRole('button', { name: 'Save changes' });
  return app;
}

const FILTER_MODE_GUIDANCE = 'Choose MUTABLE_WITH_EXCLUSION or IMMUTABLE_WITH_EXCLUSION first.';

it.each([false, true])('shows all supported fields and rules before submit (Edit %s)', async (edit) => {
  const app = await open(edit);
  for (const label of [
    'Prefix',
    'Description',
    'Applied for',
    'Image tag mutability',
    'Exclusion filters',
    'Encryption',
    'KMS key',
    'Custom role',
    'Repository policy',
    'Lifecycle policy',
  ]) {
    expect(app.wrapper.findAllFormFields().some((field) => field.findLabel()?.getElement().textContent === label)).toBe(
      true,
    );
  }
  for (const description of [
    DESCRIPTION_RULE,
    FILTER_RULE,
    REPOSITORY_POLICY_RULE,
    LIFECYCLE_POLICY_RULE,
    'Leave all choices clear to send an empty list.',
    'You can add up to 50 tags. Use unique, nonempty keys of up to 128 characters without the aws: prefix. Values can have up to 256 characters.',
  ]) {
    expect(screen.getByText(description)).toBeVisible();
  }
  for (const application of ['REPLICATION', 'PULL_THROUGH_CACHE', 'CREATE_ON_PUSH']) {
    expect(applicationControl(application)).toHaveAccessibleDescription(
      `Leave all choices clear to send an empty list. Include ${application} in Applied for.`,
    );
  }
  for (const mode of ['MUTABLE', 'IMMUTABLE', 'MUTABLE_WITH_EXCLUSION', 'IMMUTABLE_WITH_EXCLUSION']) {
    expect(app.radio('Image tag mutability', mode)).toHaveAccessibleDescription(
      expect.stringContaining(`Set image tag mutability to ${mode}.`),
    );
  }
  expect(app.radio('Encryption', 'AES256')).toHaveAccessibleDescription(
    expect.stringContaining('Use AES256 without a key selection.'),
  );
  expect(app.radio('Encryption', 'KMS')).toHaveAccessibleDescription(
    expect.stringContaining('Use KMS with an optional key ARN.'),
  );
  expect(screen.queryByRole('radio', { name: 'KMS_DSSE' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Resource tags' })).toBeVisible();
  if (edit) {
    expect(screen.getByText(EDIT_FILTER_RULE)).toBeVisible();
    expect(screen.queryByText(FILTER_MODE_GUIDANCE)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Prefix' })).not.toBeInTheDocument();
    expect(screen.getByText('WILDCARD')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Filter type' })).not.toBeInTheDocument();
    expect(button('Add filter')).not.toHaveAttribute('aria-disabled', 'true');
  } else {
    expect(text('Prefix')).toHaveAccessibleDescription(PREFIX_RULE);
    expect(button('Add filter')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(FILTER_MODE_GUIDANCE)).toBeVisible();
  }
});

it.each(['MUTABLE_WITH_EXCLUSION', 'IMMUTABLE_WITH_EXCLUSION'])(
  'shows the Add filter prerequisite only in a plain mode on Create when switching to and from %s',
  (mode) => {
    const app = openForm();
    fireEvent.click(app.radio('Image tag mutability', mode));
    expect(button('Add filter')).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText(FILTER_MODE_GUIDANCE)).not.toBeInTheDocument();
    expect(screen.getByText(FILTER_RULE)).toBeVisible();

    fireEvent.click(app.radio('Image tag mutability', 'IMMUTABLE'));
    expect(button('Add filter')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(FILTER_MODE_GUIDANCE)).toBeVisible();
    expect(screen.getByText(FILTER_RULE)).toBeVisible();
  },
);

it('shows all simultaneous errors beside their rules, retires corrections and focuses each first remaining field', () => {
  const app = openForm();
  enter('Description', 'd'.repeat(257));
  fireEvent.click(app.radio('Image tag mutability', 'MUTABLE_WITH_EXCLUSION'));
  fireEvent.click(button('Add filter'));
  fireEvent.click(button('Add tag'));
  enter('Value - optional', 'v'.repeat(257));
  enter('Lifecycle policy', 'l'.repeat(30_721));
  submitCreate();
  expect(text('Prefix')).toHaveFocus();
  expect(text('Prefix')).toHaveAccessibleDescription(expect.stringContaining('Enter a prefix.'));
  expect(text('Description')).toHaveAccessibleDescription(expect.stringContaining(DESCRIPTION_RULE));
  expect(text('Filter')).toHaveAccessibleDescription(expect.stringContaining('Use 1–128 characters.'));
  expect(text('Key')).toHaveAccessibleDescription(expect.stringContaining('Enter a key.'));
  expect(text('Value - optional')).toHaveAccessibleDescription(
    expect.stringContaining('A value can have up to 256 characters.'),
  );
  expect(text('Lifecycle policy')).toHaveAccessibleDescription(expect.stringContaining(LIFECYCLE_POLICY_RULE));
  expect(writeCalls()).toHaveLength(0);

  enter('Prefix', PREFIX);
  expect(text('Prefix')).toHaveAccessibleDescription(PREFIX_RULE);
  submitCreate();
  expect(text('Description')).toHaveFocus();
  enter('Description', '');
  submitCreate();
  expect(text('Filter')).toHaveFocus();
  enter('Filter', '*');
  enter('Key', 'team');
  submitCreate();
  expect(text('Value - optional')).toHaveFocus();
  enter('Value - optional', '');
  submitCreate();
  expect(text('Lifecycle policy')).toHaveFocus();
  expect(text('Filter')).not.toHaveAttribute('aria-invalid', 'true');
  expect(writeCalls()).toHaveLength(0);
});

it('accepts exact text limits and sends whitespace and multilines verbatim', async () => {
  openForm();
  const description = 'd'.repeat(256);
  const repositoryPolicy = `  plain text\n${'r'.repeat(10_225)}  `;
  const lifecyclePolicy = `  plain text\n${'l'.repeat(30_705)}  `;
  expect(repositoryPolicy).toHaveLength(10_240);
  expect(lifecyclePolicy).toHaveLength(30_720);
  enter('Prefix', PREFIX);
  enter('Description', description);
  enter('Repository policy', repositoryPolicy + ' ');
  enter('Lifecycle policy', lifecyclePolicy + ' ');
  submitCreate();
  expect(text('Repository policy')).toHaveFocus();
  expect(text('Repository policy')).toHaveAccessibleDescription(expect.stringContaining(REPOSITORY_POLICY_RULE));
  expect(writeCalls()).toHaveLength(0);
  enter('Repository policy', repositoryPolicy);
  enter('Lifecycle policy', lifecyclePolicy);
  submitCreate();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({ prefix: PREFIX, appliedFor: [], description, repositoryPolicy, lifecyclePolicy });
});

it.each(['a', 'a'.repeat(256), 'ROOT', 'path/to/a.b_c__d---e/'])('accepts prefix %s', async (prefix) => {
  openForm();
  enter('Prefix', prefix);
  submitCreate();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({ prefix, appliedFor: [] });
});

it.each(['', 'Upper/path', ' root', 'root ', 'a/b c', 'a//b', '/a', 'a___b', 'a..b', 'a.-b', 'a'.repeat(257)])(
  'refuses invalid prefix %j and identifies its rule',
  (prefix) => {
    openForm();
    enter('Prefix', prefix);
    submitCreate();
    expect(text('Prefix')).toHaveFocus();
    expect(text('Prefix')).toHaveAttribute('aria-invalid', 'true');
    expect(text('Prefix')).toHaveAccessibleDescription(expect.stringContaining(PREFIX_RULE));
    expect(writeCalls()).toHaveLength(0);
  },
);

it.each(['MUTABLE_WITH_EXCLUSION', 'IMMUTABLE_WITH_EXCLUSION'])('requires 1–5 ordered filters for %s', async (mode) => {
  const app = openForm();
  enter('Prefix', PREFIX);
  fireEvent.click(app.radio('Image tag mutability', mode));
  submitCreate();
  expect(screen.getByText('Add a filter.')).toBeVisible();
  expect(button('Add filter')).toHaveFocus();
  expect(writeCalls()).toHaveLength(0);
  fireEvent.click(button('Add filter'));
  fireEvent.click(button('Remove filter 1'));
  expect(screen.getByText('Add a filter.')).toBeVisible();
  const max = 'a'.repeat(128);
  const values = ['aA9._-*', 'same', 'same', max, 'last'];
  for (const [index, value] of values.entries()) {
    fireEvent.click(button('Add filter'));
    change(required(texts('Filter')[index]), value);
  }
  expect(screen.getAllByText('WILDCARD')).toHaveLength(5);
  expect(button('Add filter')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(button('Add filter'));
  expect(texts('Filter')).toHaveLength(5);
  fireEvent.click(button('Remove filter 3'));
  expect(screen.queryByRole('button', { name: 'Remove filter 5' })).not.toBeInTheDocument();
  expect(texts('Filter').map((item) => (item as HTMLInputElement).value)).toEqual(['aA9._-*', 'same', max, 'last']);
  fireEvent.click(button('Add filter'));
  change(required(texts('Filter')[4]), 'same');
  submitCreate();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({
    prefix: PREFIX,
    appliedFor: [],
    imageTagMutability: mode,
    imageTagMutabilityExclusionFilters: ['aA9._-*', 'same', max, 'last', 'same'].map((filter) => ({
      filter,
      filterType: 'WILDCARD',
    })),
  });
});

it.each(['', 'a'.repeat(129), 'with space', 'a/b', 'a?b'])('rejects filter %j', (filter) => {
  const app = openForm();
  enter('Prefix', PREFIX);
  fireEvent.click(app.radio('Image tag mutability', 'MUTABLE_WITH_EXCLUSION'));
  fireEvent.click(button('Add filter'));
  enter('Filter', filter);
  submitCreate();
  expect(text('Filter')).toHaveFocus();
  expect(text('Filter')).toHaveAttribute('aria-invalid', 'true');
  expect(writeCalls()).toHaveLength(0);
});

it.each([false, true])('validates all tags on a changed list (Edit %s)', async (edit) => {
  if (edit) send.mockResolvedValueOnce(reply({ ...HELD, resourceTags: [] }));
  await open(edit);
  if (!edit) enter('Prefix', PREFIX);
  for (let count = 0; count < 6; count += 1) fireEvent.click(button('Add tag'));
  const keys = screen.getAllByRole('textbox', { name: 'Key' });
  const values = screen.getAllByRole('textbox', { name: 'Value - optional' });
  const examples = ['', 'same', 'same', 'aws:name', 'k'.repeat(129), 'valid'];
  for (const [index, key] of examples.entries()) change(required(keys[index]), key);
  change(required(values[5]), 'v'.repeat(257));
  const submit = edit ? submitEdit : submitCreate;
  submit();
  expect(keys[0]).toHaveFocus();
  expect(keys[0]).toHaveAccessibleDescription(expect.stringContaining('Enter a key.'));
  expect(keys[2]).toHaveAccessibleDescription(expect.stringContaining('This key is already used.'));
  expect(keys[3]).toHaveAccessibleDescription(expect.stringContaining('A key cannot begin with “aws:”.'));
  expect(keys[4]).toHaveAccessibleDescription(expect.stringContaining('A key can have up to 128 characters.'));
  expect(values[5]).toHaveAccessibleDescription(expect.stringContaining('A value can have up to 256 characters.'));
  change(required(keys[0]), 'first');
  change(required(keys[2]), 'another');
  change(required(keys[3]), 'local:name');
  change(required(keys[4]), 'k'.repeat(128));
  submit();
  expect(values[5]).toHaveFocus();
  expect(writeCalls()).toHaveLength(0);
  change(required(values[5]), 'v'.repeat(256));
  submit();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({
    prefix: PREFIX,
    ...(!edit && { appliedFor: [] }),
    resourceTags: ['first', 'same', 'another', 'local:name', 'k'.repeat(128), 'valid'].map((Key, index) => ({
      Key,
      Value: index === 5 ? 'v'.repeat(256) : '',
    })),
  });
});

it('allows fifty tags and disables addition at the limit', async () => {
  const resourceTags = Array.from({ length: 49 }, (_, index) => ({ Key: `tag-${index}`, Value: '' }));
  send.mockResolvedValueOnce(reply({ ...HELD, resourceTags }));
  await open(true);
  fireEvent.click(button('Add tag'));
  const keys = screen.getAllByRole('textbox', { name: 'Key' });
  expect(keys).toHaveLength(50);
  change(required(keys[49]), 'fiftieth');
  expect(button('Add tag')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(button('Add tag'));
  expect(screen.getAllByRole('textbox', { name: 'Key' })).toHaveLength(50);
  submitEdit();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({ prefix: PREFIX, resourceTags: [...resourceTags, { Key: 'fiftieth', Value: '' }] });
});
