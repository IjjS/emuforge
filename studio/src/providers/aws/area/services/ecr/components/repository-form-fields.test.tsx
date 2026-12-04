import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';

import { checkRepositorySettings, initialRepositoryForm, type RepositorySettings } from '../repository-form';
import { RepositoryFormFields } from './repository-form-fields';

const defaultSettings: RepositorySettings = { mutability: 'MUTABLE', filters: [], scanOnPush: false, tags: [] };

function Fields({ start = defaultSettings, checked = false }: { start?: RepositorySettings; checked?: boolean }) {
  const [settings, setSettings] = useState(start);
  const { filterErrors, tagCheck } = checkRepositorySettings(settings);
  return (
    <RepositoryFormFields
      settings={settings}
      onChange={setSettings}
      filterErrors={checked ? filterErrors : undefined}
      tagCheck={checked ? tagCheck : undefined}
    />
  );
}

function clickButton(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function filters() {
  return screen.getAllByRole('textbox', { name: 'Exclusion filters Exclusion filter' });
}

it('offers each mutability value with its own description and marks the given value', () => {
  render(<Fields start={{ ...defaultSettings, mutability: 'IMMUTABLE' }} />);
  const items = [
    ['MUTABLE', 'Mutable', 'A push to a tag that an image already has moves the tag to the new image.'],
    ['IMMUTABLE', 'Immutable', 'A push to a tag that an image already has is refused.'],
    [
      'MUTABLE_WITH_EXCLUSION',
      'Mutable, with exclusions',
      'Tags can be moved, except the tags that match an exclusion filter.',
    ],
    [
      'IMMUTABLE_WITH_EXCLUSION',
      'Immutable, with exclusions',
      'Tags cannot be moved, except the tags that match an exclusion filter.',
    ],
  ] as const;
  const group = within(screen.getByRole('radiogroup'));
  expect(group.getAllByRole('radio')).toHaveLength(4);
  for (const [value, name, description] of items) {
    const radio = group.getByRole('radio', { name });
    expect(radio).toHaveAttribute('value', value);
    expect(radio).toHaveAccessibleDescription(description);
  }
  expect(group.getByRole('radio', { name: 'Immutable' })).toBeChecked();
});

it('shows the empty exclusion filter editor only for a choice with exclusions', () => {
  render(<Fields />);
  expect(screen.queryByText('Exclusion filters')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Mutable, with exclusions' }));
  expect(screen.getByText('No exclusion filters')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add exclusion filter' })).toBeInTheDocument();
  expect(screen.getByText(/^1 to 128 characters\./)).toBeInTheDocument();
});

it('adds and removes a chosen filter row and keeps the other texts', () => {
  render(<Fields start={{ ...defaultSettings, mutability: 'IMMUTABLE_WITH_EXCLUSION' }} />);
  expect(screen.getByText(/^1 to 128 characters\./)).toBeInTheDocument();
  clickButton('Add exclusion filter');
  change(screen.getByRole('textbox', { name: 'Exclusion filters Exclusion filter' }), 'dev-*');
  clickButton('Add exclusion filter');
  const [, second] = filters();
  const [removeFirst] = screen.getAllByRole('button', { name: 'Remove' });
  if (second === undefined || removeFirst === undefined) throw new Error('Expected both filter rows');
  change(second, 'rc.*');
  fireEvent.click(removeFirst);
  expect(screen.getByRole('textbox', { name: 'Exclusion filters Exclusion filter' })).toHaveValue('rc.*');
});

it('moves focus from Add exclusion filter to the appended input', () => {
  render(<Fields start={{ ...defaultSettings, mutability: 'IMMUTABLE_WITH_EXCLUSION', filters: ['dev-*'] }} />);
  const addButton = screen.getByRole('button', { name: 'Add exclusion filter' });
  addButton.focus();
  expect(addButton).toHaveFocus();

  fireEvent.click(addButton);

  expect(filters()).toHaveLength(2);
  expect(filters()[1]).toHaveFocus();
});

it('explains the five-row limit and cannot add a sixth filter', () => {
  render(
    <Fields
      start={{ ...defaultSettings, mutability: 'IMMUTABLE_WITH_EXCLUSION', filters: ['a', 'b', 'c', 'd', 'e'] }}
    />,
  );
  expect(screen.getByRole('button', { name: 'Add exclusion filter' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('You can add up to five exclusion filters.')).toBeInTheDocument();
  clickButton('Add exclusion filter');
  expect(filters()).toHaveLength(5);
});

it('attaches a checked filter message to the row that failed', () => {
  render(
    <Fields start={{ ...defaultSettings, mutability: 'IMMUTABLE_WITH_EXCLUSION', filters: ['dev-*', ''] }} checked />,
  );
  const [good, bad] = filters();

  expect(good).not.toHaveAccessibleDescription('Use 1 to 128 characters.');
  expect(bad).toHaveAccessibleDescription(expect.stringContaining('Use 1 to 128 characters.'));
});

it.each([false, true])('shows the scan-on-push setting when it is %s', (scanOnPush) => {
  const { container } = render(<Fields start={{ ...defaultSettings, scanOnPush }} />);
  const toggle = createWrapper(container).findToggle();
  expect(toggle?.findLabel().getElement()).toHaveTextContent('Scan on push');
  expect(toggle?.findDescription()?.getElement()).toHaveTextContent(
    'The emulator stores this setting and reports it with the repository.',
  );
  expect(toggle?.findNativeInput().getElement().checked).toBe(scanOnPush);
});

it('checks tag fields and explains why no resource tag can be added at the limit', () => {
  const tags = [
    { key: 'aws:internal', value: '' },
    { key: 'duplicate', value: '' },
    { key: 'duplicate', value: '' },
    { key: 'k'.repeat(129), value: 'v'.repeat(257) },
    ...Array.from({ length: 46 }, (_, index) => ({ key: `key-${String(index)}`, value: '' })),
  ];
  render(<Fields start={{ ...defaultSettings, tags }} checked />);

  expect(screen.getByRole('heading', { name: 'Resource tags' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add resource tag' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('You can add up to 50 resource tags.')).toBeInTheDocument();
  const keys = screen.getAllByRole('textbox', { name: 'Key' });
  expect(keys[0]).toHaveAccessibleDescription('A key cannot begin with “aws:”.');
  expect(keys[2]).toHaveAccessibleDescription('This key is already used.');
  expect(keys[3]).toHaveAccessibleDescription('A key can have up to 128 characters.');
  expect(screen.getAllByRole('textbox', { name: 'Value - optional' })[3]).toHaveAccessibleDescription(
    'A value can have up to 256 characters.',
  );
});

it('makes the settings controls unavailable while sending', () => {
  const settings = {
    ...initialRepositoryForm,
    mutability: 'MUTABLE_WITH_EXCLUSION' as const,
    filters: ['dev-*'],
    tags: [{ key: 'team', value: 'dev' }],
  };
  const onChange = vi.fn();
  const { container } = render(<RepositoryFormFields settings={settings} onChange={onChange} disabled />);

  for (const input of [...screen.getAllByRole('radio'), ...screen.getAllByRole('textbox')]) {
    expect(input).toBeDisabled();
  }
  expect(createWrapper(container).findToggle()?.findNativeInput().getElement()).toBeDisabled();
  for (const button of ['Add exclusion filter', 'Add resource tag']) {
    expect(screen.getByRole('button', { name: button })).toHaveAttribute('aria-disabled', 'true');
    clickButton(button);
  }
  expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});
