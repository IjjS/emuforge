import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { SchemaAttribute } from '../pool-api';
import { deleteUserAttributes, updateUserAttributes } from '../user-api';
import type { UserAttribute } from '../users-api';
import { EditAttributesDialog } from './edit-attributes-dialog';

vi.mock('../user-api', async (load) => ({
  ...(await load<typeof import('../user-api')>()),
  deleteUserAttributes: vi.fn(),
  updateUserAttributes: vi.fn(),
}));

const remove = vi.mocked(deleteUserAttributes);
const update = vi.mocked(updateUserAttributes);
const page = createWrapper();
const endpoint = 'http://127.0.0.1:8418';
const POOL = 'us-east-1_abc123';
const SCHEMA: SchemaAttribute[] = [
  { name: 'sub', type: 'String', mutable: false, required: true },
  { name: 'email', type: 'String', mutable: true, required: true },
  { name: 'email_verified', type: 'Boolean', mutable: true },
  { name: 'name', type: 'String', mutable: true },
  { name: 'nickname', type: 'String', mutable: true },
  { name: 'family_name', type: 'String', mutable: true },
  { name: 'gender', type: 'String', mutable: true },
  { name: 'birthdate', type: 'String', mutable: false },
  { name: 'locale', type: 'String', mutable: true, required: true },
];
const ATTRIBUTES: UserAttribute[] = [
  { name: 'sub', value: 'abc-1' },
  { name: 'email', value: 'a@example.com' },
  { name: 'email_verified', value: 'true' },
  { name: 'name', value: 'A' },
  { name: 'nickname', value: 'n' },
  { name: 'birthdate', value: '2000-01-01' },
];

beforeEach(() => {
  remove.mockReset().mockResolvedValue(undefined);
  update.mockReset().mockResolvedValue(undefined);
});

function open(attributes: UserAttribute[] = ATTRIBUTES, email?: string) {
  const saved = vi.fn();
  const halfway = vi.fn();
  const dismissed = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    const [unavailable, setUnavailable] = useState<string>();
    return (
      <QueryClientProvider client={new QueryClient()}>
        <AreaRootContext.Provider value={root}>
          <div ref={root}>
            <button type="button" onClick={() => setVisible(true)}>
              Open again
            </button>
            {visible && (
              <EditAttributesDialog
                endpoint={endpoint}
                poolId={POOL}
                email={email}
                username="carol"
                attributes={attributes}
                schema={SCHEMA}
                unavailable={unavailable}
                onUnavailable={setUnavailable}
                onSaved={saved}
                onHalfway={halfway}
                onDismiss={() => {
                  dismissed();
                  setVisible(false);
                }}
              />
            )}
          </div>
        </AreaRootContext.Provider>
      </QueryClientProvider>
    );
  }
  const view = render(<Area />);
  return { saved, halfway, dismissed, view };
}

async function dialog() {
  return waitFor(() => {
    const modal = page.findModal();
    if (!modal?.isVisible()) throw new Error('Dialog is missing');
    return modal;
  });
}

const save = (modal: Awaited<ReturnType<typeof dialog>>) => {
  const action = modal
    .findFooter()
    ?.findAllButtons()
    .find((button) => button.findTextRegion()?.getElement().textContent === 'Save');
  if (!action) throw new Error('No Save');
  return action;
};
const valueInput = (modal: Awaited<ReturnType<typeof dialog>>, attribute: string) => {
  const input = modal
    .findContent()
    .findAllInputs()
    .find(
      (candidate) => candidate.findNativeInput().getElement().getAttribute('aria-label') === `Value of ${attribute}`,
    );
  if (!input) throw new Error(`No value of ${attribute}`);
  return input.findNativeInput().getElement();
};
const removeButton = (attribute: string) =>
  document.querySelector<HTMLElement>(`button[aria-label="Remove attribute ${attribute}"]`);
const alertText = (modal: Awaited<ReturnType<typeof dialog>>) =>
  modal.findContent().findAlert()?.getElement().textContent;

it('shows a row for each mutable attribute the user has, `sub` and the immutable listed and not editable, the email sentence, and no remove control for a required one', async () => {
  open();
  const modal = await dialog();
  const text = modal.findContent().getElement();
  for (const name of ['email', 'name', 'nickname']) {
    expect(valueInput(modal, name)).toBeInTheDocument();
  }
  expect(modal.findContent().findSelect()?.findTrigger().getElement()).toHaveTextContent('true');
  expect(text).toHaveTextContent('subabc-1');
  expect(text).toHaveTextContent('birthdate2000-01-01');
  expect(() => valueInput(modal, 'sub')).toThrow();
  expect(() => valueInput(modal, 'birthdate')).toThrow();
  expect(text).toHaveTextContent(
    'Changing the email marks it as not verified, unless email_verified is set in the same save.',
  );
  expect(removeButton('email')).toBeNull();
  expect(removeButton('nickname')).not.toBeNull();
});

it('"Add attribute" offers the mutable attributes the user lacks with type and "Required", never `sub`, an immutable one, one the user has or one a row holds', async () => {
  open();
  const modal = await dialog();
  fireEvent.click(modal.findContent().findAttributeEditor()?.findAddButton().getElement() as HTMLElement);
  const select = modal.findContent().findAllSelects()[1];
  select?.openDropdown();
  const options = select?.findDropdown().findOptions() ?? [];
  expect(options.map((option) => option.findLabel()?.getElement().textContent)).toEqual([
    'family_name',
    'gender',
    'locale',
  ]);
  expect(options.map((option) => option.findDescription()?.getElement().textContent)).toEqual([
    'String',
    'String',
    'String, Required',
  ]);
  select?.selectOptionByValue('family_name');
  fireEvent.click(modal.findContent().findAttributeEditor()?.findAddButton().getElement() as HTMLElement);
  const second = modal.findContent().findAllSelects()[2];
  second?.openDropdown();
  expect(
    second
      ?.findDropdown()
      .findOptions()
      .map((option) => option.findLabel()?.getElement().textContent),
  ).toEqual(['gender', 'locale']);
});

it('says a value emptied needs a value and sends nothing; nothing changed saves nothing and closes', async () => {
  const { saved, dismissed } = open();
  const modal = await dialog();
  fireEvent.change(valueInput(modal, 'name'), { target: { value: '' } });
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(modal.findContent().getElement()).toHaveTextContent('Enter a value for name.'));
  expect(remove).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  fireEvent.change(valueInput(modal, 'name'), { target: { value: 'A' } });
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(dismissed).toHaveBeenCalledOnce());
  expect(saved).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it('saves a change and a removal with both calls and tells the page', async () => {
  const { saved } = open();
  const modal = await dialog();
  fireEvent.change(valueInput(modal, 'name'), { target: { value: 'B' } });
  fireEvent.click(removeButton('nickname') as HTMLElement);
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, POOL, 'carol', ['nickname'], expect.any(AbortSignal));
  expect(update).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    POOL,
    'carol',
    [{ name: 'name', value: 'B' }],
    expect.any(AbortSignal),
  );
});

it('saves with the one call it has', async () => {
  const { saved } = open();
  const modal = await dialog();
  fireEvent.change(valueInput(modal, 'name'), { target: { value: 'B' } });
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(remove).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledOnce();
});

it('stays open with the operation and the reason, the rows kept, when the first call is refused; the page is not told', async () => {
  remove.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'AdminDeleteUserAttributes',
      code: 'InvalidParameterException',
      message: 'Cannot remove it.',
    }),
  );
  const { saved, halfway } = open();
  const modal = await dialog();
  fireEvent.change(valueInput(modal, 'name'), { target: { value: 'B' } });
  fireEvent.click(removeButton('nickname') as HTMLElement);
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(alertText(modal)).toContain('AdminDeleteUserAttributes failed'));
  expect(alertText(modal)).toContain('Cannot remove it.');
  expect(valueInput(modal, 'name')).toHaveValue('B');
  expect(update).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
  expect(halfway).not.toHaveBeenCalled();
});

it('says the removals were saved when the second call is refused, tells the page once, and a second save sends the update alone', async () => {
  update.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'AdminUpdateUserAttributes',
      code: 'InvalidParameterException',
      message: 'Too long.',
    }),
  );
  const { saved, halfway } = open();
  const modal = await dialog();
  fireEvent.change(valueInput(modal, 'name'), { target: { value: 'B' } });
  fireEvent.click(removeButton('nickname') as HTMLElement);
  fireEvent.click(save(modal).getElement());
  const sentence =
    'The removals were saved. The added and changed attributes were not: AdminUpdateUserAttributes: Too long.';
  await waitFor(() => expect(alertText(modal)).toContain(sentence));
  expect(halfway).toHaveBeenCalledExactlyOnceWith(sentence);
  expect(valueInput(modal, 'name')).toHaveValue('B');
  expect(page.findModal()?.isVisible()).toBe(true);
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(remove).toHaveBeenCalledOnce();
  expect(update).toHaveBeenCalledTimes(2);
  expect(update).toHaveBeenLastCalledWith(
    endpoint,
    POOL,
    'carol',
    [{ name: 'name', value: 'B' }],
    expect.any(AbortSignal),
  );
  expect(halfway).toHaveBeenCalledOnce();
});

it('reads "Attributes partly saved" only for the save that stopped half-way: a later refusal of the removals shows its own failure', async () => {
  update.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'AdminUpdateUserAttributes',
      code: 'InvalidParameterException',
      message: 'Too long.',
    }),
  );
  remove.mockResolvedValueOnce(undefined).mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'AdminDeleteUserAttributes',
      code: 'InvalidParameterException',
      message: 'Cannot remove it.',
    }),
  );
  const { saved, halfway } = open([...ATTRIBUTES, { name: 'gender', value: 'f' }]);
  const modal = await dialog();
  fireEvent.change(valueInput(modal, 'name'), { target: { value: 'B' } });
  fireEvent.click(removeButton('nickname') as HTMLElement);
  fireEvent.click(save(modal).getElement());
  await waitFor(() =>
    expect(modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent('Attributes partly saved'),
  );
  expect(alertText(modal)).toContain('The removals were saved.');
  fireEvent.click(removeButton('gender') as HTMLElement);
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(alertText(modal)).toContain('AdminDeleteUserAttributes failed'));
  expect(alertText(modal)).toContain('Cannot remove it.');
  expect(alertText(modal)).not.toContain('partly saved');
  expect(alertText(modal)).not.toContain('The removals were saved.');
  expect(saved).not.toHaveBeenCalled();
  expect(halfway).toHaveBeenCalledOnce();
});

it.each([
  ['AdminDeleteUserAttributes', true],
  ['AdminUpdateUserAttributes', false],
] as const)(
  '(501) %s keeps the dialog with it named and Save disabled, and so when opened again',
  async (operation, onRemoval) => {
    const refused = new RequestError({ kind: 'not-implemented', operation });
    if (onRemoval) remove.mockRejectedValueOnce(refused);
    else update.mockRejectedValueOnce(refused);
    const { saved, view } = open();
    const modal = await dialog();
    fireEvent.change(valueInput(modal, 'name'), { target: { value: 'B' } });
    if (onRemoval) fireEvent.click(removeButton('nickname') as HTMLElement);
    fireEvent.click(save(modal).getElement());
    await waitFor(() => expect(alertText(modal)).toContain('Not implemented by the emulator'));
    expect(alertText(modal)).toContain(operation);
    expect(valueInput(modal, 'name')).toHaveValue('B');
    expect(save(modal).getElement()).toBeDisabled();
    expect(saved).not.toHaveBeenCalled();
    const cancel = modal
      .findFooter()
      ?.findAllButtons()
      .find((button) => button.findTextRegion()?.getElement().textContent === 'Cancel');
    fireEvent.click(cancel?.getElement() as HTMLElement);
    await waitFor(() => expect(page.findModal()).toBeNull());
    fireEvent.click(view.getByRole('button', { name: 'Open again' }));
    const again = await dialog();
    expect(alertText(again)).toContain(operation);
    expect(save(again).getElement()).toBeDisabled();
    fireEvent.click(save(again).getElement());
    await act(async () => undefined);
    expect(remove.mock.calls.length + update.mock.calls.length).toBe(1);
  },
);

it("names the user by its email as the body's first line when the user has one, and leaves the heading as it is", async () => {
  open(ATTRIBUTES, 'carol@example.com');
  const modal = await dialog();
  expect(modal.getElement()).toHaveAccessibleName('Edit attributes of carol');
  expect(modal.findContent().getElement().firstElementChild).toHaveTextContent('carol@example.com');
});

it('offers a Boolean attribute as a choice of true and false and saves the one chosen', async () => {
  open();
  const modal = await dialog();
  const choice = modal.findContent().findSelect();
  if (!choice) throw new Error('No choice for email_verified');
  expect(choice.findTrigger().getElement()).toHaveTextContent('true');
  choice.openDropdown();
  expect(
    choice
      .findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent),
  ).toEqual(['true', 'false']);
  choice.selectOptionByValue('false');
  fireEvent.click(save(modal).getElement());
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(update.mock.calls[0]?.[3]).toEqual([{ name: 'email_verified', value: 'false' }]);
});
