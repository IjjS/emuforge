import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { clientFormErrors, initialClientForm, type ClientForm } from '../client-form';
import { ClientFormFields } from './client-form-fields';

function Harness({
  initial = initialClientForm(),
  existing,
  showErrors = false,
}: {
  initial?: ClientForm;
  existing?: { hasSecret: boolean };
  showErrors?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState(initial);
  return (
    <AreaRootContext.Provider value={root}>
      <div ref={root}>
        <ClientFormFields
          form={form}
          errors={showErrors ? clientFormErrors(form) : undefined}
          existing={existing}
          onChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
        />
        <output data-testid="form">{JSON.stringify(form)}</output>
      </div>
    </AreaRootContext.Provider>
  );
}

const formValue = () => JSON.parse(screen.getByTestId('form').textContent ?? '{}') as ClientForm;

it("shows the name's rule from the start, a number and a unit for each validity with what an empty one means, and the secret's checkbox with its description", () => {
  render(<Harness />);
  expect(screen.getByRole('textbox', { name: /User pool client name/ })).toHaveAccessibleDescription(
    '1 to 128 characters. Letters, digits, spaces and _ + = , . @ - only.',
  );
  expect(screen.getByRole('textbox', { name: 'Access token validity number' })).toHaveAccessibleDescription(
    "Leave empty for the emulator's default. From 5 minutes to 1 day.",
  );
  expect(screen.getByRole('textbox', { name: 'ID token validity number' })).toHaveAccessibleDescription(
    "Leave empty for the emulator's default. From 5 minutes to 1 day.",
  );
  expect(screen.getByRole('textbox', { name: 'Refresh token validity number' })).toHaveAccessibleDescription(
    "Leave empty for the emulator's default. From 60 minutes to 3,650 days.",
  );
  const secret = screen.getByRole('checkbox', { name: /Generate a client secret/ });
  expect(secret).toHaveAccessibleDescription(
    "The emulator creates a secret for this client. It can be read on the client's page.",
  );
  fireEvent.click(secret);
  expect(formValue().generateSecret).toBe(true);
});

it('offers every flow as a described option, with the three defaults chosen, and adds and removes a choice', () => {
  const { container } = render(<Harness />);
  const multiselect = createWrapper(container).findMultiselect();
  if (!multiselect) throw new Error('No flows field');
  expect(multiselect.findTokens().map((token) => token.getElement().textContent)).toEqual([
    expect.stringContaining('Refresh token'),
    expect.stringContaining('User SRP'),
    expect.stringContaining('Custom authentication'),
  ]);
  multiselect.openDropdown();
  const options = multiselect.findDropdown().findOptions();
  expect(options).toHaveLength(10);
  expect(options.every((option) => (option.findDescription()?.getElement().textContent ?? '') !== '')).toBe(true);
  multiselect.selectOptionByValue('ALLOW_ADMIN_USER_PASSWORD_AUTH');
  expect(formValue().flows).toEqual([
    'ALLOW_REFRESH_TOKEN_AUTH',
    'ALLOW_USER_SRP_AUTH',
    'ALLOW_CUSTOM_AUTH',
    'ALLOW_ADMIN_USER_PASSWORD_AUTH',
  ]);
  multiselect.selectOptionByValue('ALLOW_USER_SRP_AUTH');
  expect(formValue().flows).not.toContain('ALLOW_USER_SRP_AUTH');
});

it('keeps a flow outside the enumeration among the options when the client has it', () => {
  const { container } = render(<Harness initial={{ ...initialClientForm(), flows: ['SOMETHING_NEW'] }} />);
  const multiselect = createWrapper(container).findMultiselect();
  multiselect?.openDropdown();
  expect(multiselect?.findDropdown().findOptionByValue('SOMETHING_NEW')).not.toBeNull();
});

function errorOf(container: HTMLElement, label: string) {
  const field = createWrapper(container)
    .findAllFormFields()
    .find((candidate) => candidate.findLabel()?.getElement().textContent === label);
  if (!field) throw new Error(`No field labelled ${label}`);
  return field.findError()?.getElement().textContent;
}

it("shows the field's message under it once the form is tried, and under no other field", () => {
  const { container } = render(
    <Harness
      showErrors
      initial={{ ...initialClientForm(), name: 'a/b', accessToken: { amount: '4', unit: 'minutes' } }}
    />,
  );
  expect(errorOf(container, 'User pool client name')).toBe('Use letters, digits, spaces and _ + = , . @ - only.');
  expect(errorOf(container, 'Access token validity')).toBe('Enter a whole number that is from 5 minutes to 1 day.');
  expect(errorOf(container, 'ID token validity')).toBeUndefined();
  expect(errorOf(container, 'Refresh token validity')).toBeUndefined();
});

it('changes a validity by its number and by its unit', () => {
  const { container } = render(<Harness />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Access token validity number' }), { target: { value: '10' } });
  expect(formValue().accessToken).toEqual({ amount: '10', unit: 'hours' });
  const unit = createWrapper(container).findAllSelects()[0];
  unit?.openDropdown();
  unit?.selectOptionByValue('minutes');
  expect(formValue().accessToken).toEqual({ amount: '10', unit: 'minutes' });
});

it('told the client exists (S11): no "Generate a client secret", and it says whether the client has a secret', () => {
  const first = render(<Harness existing={{ hasSecret: true }} />);
  expect(screen.queryByRole('checkbox', { name: /Generate a client secret/ })).not.toBeInTheDocument();
  expect(first.container).toHaveTextContent('This client has a secret.');
  first.unmount();
  const second = render(<Harness existing={{ hasSecret: false }} />);
  expect(second.container).toHaveTextContent('Client secretNone');
});
