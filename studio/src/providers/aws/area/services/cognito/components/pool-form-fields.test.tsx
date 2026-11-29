import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { initialPoolForm, poolFormErrors, type PoolForm } from '../pool-form';
import { PoolFormFields } from './pool-form-fields';

function Harness({
  initial = initialPoolForm(),
  signInFixed = false,
  showErrors = false,
}: {
  initial?: PoolForm;
  signInFixed?: boolean;
  showErrors?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState(initial);
  return (
    <AreaRootContext.Provider value={root}>
      <div ref={root}>
        <PoolFormFields
          form={form}
          errors={showErrors ? poolFormErrors(form) : undefined}
          signInFixed={signInFixed}
          onChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
        />
        <output data-testid="form">{JSON.stringify(form)}</output>
      </div>
    </AreaRootContext.Provider>
  );
}

const formValue = () => JSON.parse(screen.getByTestId('form').textContent ?? '{}') as PoolForm;

it("shows the name's rule from the start as constraint text, and the ranges of the minimum length and the days", () => {
  render(<Harness />);
  expect(screen.getByRole('textbox', { name: /User pool name/ })).toHaveAccessibleDescription(
    '1 to 128 characters. Letters, digits, spaces and _ + = , . @ - only.',
  );
  expect(screen.getByRole('textbox', { name: /Minimum length/ })).toHaveAccessibleDescription(
    'A whole number from 6 to 99.',
  );
  expect(screen.getByRole('textbox', { name: /Temporary password valid for/ })).toHaveAccessibleDescription(
    'A whole number from 1 to 365.',
  );
});

it('describes each option of sign-in and of the tier, and each is chosen by its value', () => {
  const { container } = render(<Harness />);
  const wrapper = createWrapper(container);
  const [signIn, , tier] = wrapper.findAllSelects();
  signIn?.openDropdown();
  const described =
    signIn
      ?.findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent) ?? [];
  expect(described).toEqual([
    expect.stringContaining('UsernameEach user has a username of its own.'),
    expect.stringContaining("EmailA user's name is an email address."),
    expect.stringContaining("Phone numberA user's name is a phone number."),
    expect.stringContaining("Email or phone numberA user's name is either."),
  ]);
  signIn?.selectOptionByValue('both');
  expect(formValue().signIn).toBe('both');
  tier?.openDropdown();
  const tiers =
    tier
      ?.findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent) ?? [];
  expect(tiers).toEqual([
    'LiteThe emulator stores the tier as LITE.',
    'EssentialsThe emulator stores the tier as ESSENTIALS.',
    'PlusThe emulator stores the tier as PLUS.',
  ]);
  tier?.selectOptionByValue('PLUS');
  expect(formValue().tier).toBe('PLUS');
});

it('changes the case sensitivity, the protection and the four requirements', () => {
  const { container } = render(<Harness />);
  createWrapper(container).findAllSelects()[1]?.openDropdown();
  createWrapper(container).findAllSelects()[1]?.selectOptionByValue('insensitive');
  expect(formValue().caseSensitive).toBe(false);
  fireEvent.click(screen.getByRole('checkbox', { name: /Deletion protection/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Require symbols' }));
  expect(formValue()).toMatchObject({ deletionProtection: true, requireSymbols: false, requireNumbers: true });
});

it("shows a field's message at its field once errors are given", () => {
  const { container } = render(<Harness initial={{ ...initialPoolForm(), minimumLength: '5' }} showErrors />);
  const errorOf = (label: string) =>
    createWrapper(container)
      .findAllFormFields()
      .find((field) => field.findLabel()?.getElement().textContent?.includes(label))
      ?.findError()
      ?.getElement().textContent;
  expect(errorOf('User pool name')).toBe('Enter a user pool name.');
  expect(errorOf('Minimum length')).toBe('Enter a whole number from 6 to 99.');
  expect(errorOf('Temporary password valid for')).toBeUndefined();
});

it("shows the pool's own sign-in and case sensitivity as text, not as fields, when told they cannot be changed", () => {
  const { container } = render(
    <Harness initial={{ ...initialPoolForm(), signIn: 'email', caseSensitive: false }} signInFixed />,
  );
  expect(createWrapper(container).findAllSelects()).toHaveLength(1);
  expect(screen.getByText('Email')).toBeInTheDocument();
  expect(screen.getByText('Not case sensitive')).toBeInTheDocument();
  expect(screen.getByText('These are set when the user pool is created and cannot be changed.')).toBeInTheDocument();
});

it('says nothing of sign-in being fixed while they are fields', () => {
  render(<Harness />);
  expect(screen.queryByText(/cannot be changed/)).not.toBeInTheDocument();
});
