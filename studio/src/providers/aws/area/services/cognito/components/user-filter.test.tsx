import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { UserFilterBar } from './user-filter';

function open() {
  const onSearch = vi.fn();
  const onClear = vi.fn();
  const { container } = render(<UserFilterBar onSearch={onSearch} onClear={onClear} />);
  const wrapper = createWrapper(container);
  const selects = () => wrapper.findAllSelects();
  const choose = (index: number, value: string) => {
    const select = selects()[index];
    if (!select) throw new Error('No such select');
    select.openDropdown();
    select.selectOptionByValue(value);
  };
  return { onSearch, onClear, wrapper, selects, choose };
}

it('offers the ten attributes, and describes a text attribute by what it matches', () => {
  const { selects } = open();
  const attribute = selects()[0];
  attribute?.openDropdown();
  expect(
    attribute
      ?.findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent),
  ).toEqual([
    'Username',
    'Email',
    'Phone number',
    'Name',
    'Given name',
    'Family name',
    'Preferred username',
    'Sub',
    'Status',
    'Enabled',
  ]);
  expect(
    screen.getByText('Finds users whose username begins with the text. Upper and lower case are different.'),
  ).toBeInTheDocument();
});

it.each([
  ['phone_number', 'phone number'],
  ['given_name', 'given name'],
  ['sub', 'sub'],
])('words the description for %s', (value, words) => {
  const { choose } = open();
  choose(0, value);
  expect(
    screen.getByText(`Finds users whose ${words} begins with the text. Upper and lower case are different.`),
  ).toBeInTheDocument();
});

it('"Search" gives the attribute and the text, and Enter in the text searches too', () => {
  const { onSearch, choose } = open();
  choose(0, 'email');
  const text = screen.getByRole('textbox', { name: /Text/ });
  fireEvent.change(text, { target: { value: 'car' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(onSearch).toHaveBeenCalledExactlyOnceWith({ attribute: 'email', value: 'car' });
  fireEvent.submit(text);
  expect(onSearch).toHaveBeenCalledTimes(2);
});

it('a status is a choice of its four values, sent as their API names', () => {
  const { onSearch, choose, selects } = open();
  choose(0, 'status');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  const value = selects()[1];
  value?.openDropdown();
  expect(
    value
      ?.findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent),
  ).toEqual(['Unconfirmed', 'Confirmed', 'Force change password', 'Reset required']);
  value?.selectOptionByValue('FORCE_CHANGE_PASSWORD');
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(onSearch).toHaveBeenCalledExactlyOnceWith({ attribute: 'status', value: 'FORCE_CHANGE_PASSWORD' });
});

it('enabled is a choice of "Enabled" and "Disabled"', () => {
  const { onSearch, choose, selects } = open();
  choose(0, 'enabled');
  const value = selects()[1];
  value?.openDropdown();
  expect(
    value
      ?.findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent),
  ).toEqual(['Enabled', 'Disabled']);
  value?.selectOptionByValue('Disabled');
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(onSearch).toHaveBeenCalledExactlyOnceWith({ attribute: 'enabled', value: 'Disabled' });
});

it('changing the attribute empties the value; "Clear" gives none and empties the value', () => {
  const { onSearch, onClear, choose } = open();
  fireEvent.change(screen.getByRole('textbox', { name: /Text/ }), { target: { value: 'car' } });
  choose(0, 'name');
  expect(screen.getByRole('textbox', { name: /Text/ })).toHaveValue('');
  fireEvent.change(screen.getByRole('textbox', { name: /Text/ }), { target: { value: 'ann' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onClear).toHaveBeenCalledOnce();
  expect(onSearch).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: /Text/ })).toHaveValue('');
});
