import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';

import type { SchemaAttribute } from '../pool-api';
import { attributeRowErrors, type AttributeRow } from '../user-format';
import { AttributeRows } from './attribute-rows';

const SCHEMA: SchemaAttribute[] = [
  { name: 'sub', type: 'String', required: true, mutable: false },
  { name: 'email', type: 'String', required: true, mutable: true },
  { name: 'name', type: 'String', required: false, mutable: true },
  { name: 'birthdate', type: 'String' },
  { name: 'custom:level', type: 'Number', mutable: true },
];

function Harness({
  start = [],
  showErrors = false,
  onRows,
}: {
  start?: AttributeRow[];
  showErrors?: boolean;
  onRows?: (rows: AttributeRow[]) => void;
}) {
  const [rows, setRows] = useState(start);
  return (
    <AttributeRows
      rows={rows}
      schema={SCHEMA}
      errors={attributeRowErrors(rows)}
      showErrors={showErrors}
      onChange={(next) => {
        setRows(next);
        onRows?.(next);
      }}
    />
  );
}

const editor = () => {
  const found = createWrapper(document.body).findAttributeEditor();
  if (!found) throw new Error('No attribute editor');
  return found;
};
const field = (row: number, column: number) => {
  const found = editor().findRow(row)?.findField(column);
  if (!found) throw new Error(`No field ${String(column)} in row ${String(row)}`);
  return found;
};

const valueInput = (row: number) => {
  const found = field(row, 2).findControl()?.findInput()?.findNativeInput();
  if (!found) throw new Error(`No value input in row ${String(row)}`);
  return found;
};

function optionsOf(index: number) {
  const wrapper = createWrapper(document.body);
  const select = wrapper.findAllSelects()[index];
  if (!select) throw new Error('No such row');
  select.openDropdown();
  return select.findDropdown().findOptions();
}

it('offers the schema\'s attributes but sub, each described by its type and "Required" when the schema says so', () => {
  render(<Harness start={[{ attribute: '', value: '' }]} />);
  const options = optionsOf(0);
  expect(options.map((option) => option.findLabel()?.getElement().textContent)).toEqual([
    'email',
    'name',
    'birthdate',
    'custom:level',
  ]);
  expect(options.map((option) => option.findDescription()?.getElement().textContent)).toEqual([
    'String, Required',
    'String',
    'String',
    'Number',
  ]);
});

it('does not offer an attribute already in a row to another row, and keeps it in its own', () => {
  render(
    <Harness
      start={[
        { attribute: 'email', value: 'a@b.c' },
        { attribute: '', value: '' },
      ]}
    />,
  );
  expect(optionsOf(1).map((option) => option.findLabel()?.getElement().textContent)).toEqual([
    'name',
    'birthdate',
    'custom:level',
  ]);
  const first = createWrapper(document.body).findAllSelects()[0];
  expect(first?.findTrigger().getElement()).toHaveTextContent('email');
  first?.openDropdown();
  expect(
    first
      ?.findDropdown()
      .findOptions()
      .map((option) => option.findLabel()?.getElement().textContent),
  ).toContain('email');
});

it('"Add attribute" adds a row and "Remove" removes it', () => {
  const onRows = vi.fn();
  render(<Harness onRows={onRows} />);
  expect(editor().findEmptySlot()?.getElement()).toHaveTextContent('No attributes');
  fireEvent.click(editor().findAddButton().getElement());
  expect(onRows).toHaveBeenLastCalledWith([{ attribute: '', value: '' }]);
  fireEvent.click(editor().findRow(1)?.findRemoveButton()?.getElement() ?? document.body);
  expect(onRows).toHaveBeenLastCalledWith([]);
  expect(editor().findEmptySlot()?.getElement()).toHaveTextContent('No attributes');
});

it('a row with an attribute and an empty value shows its message at its value, once errors are shown', () => {
  const { rerender } = render(<Harness start={[{ attribute: 'name', value: '' }]} />);
  expect(field(1, 2).findError()).toBeNull();
  rerender(<Harness start={[{ attribute: 'name', value: '' }]} showErrors />);
  expect(field(1, 2).findError()?.getElement()).toHaveTextContent('Enter a value for name.');
  expect(field(1, 1).findError()).toBeNull();
});

it('types a value into its row', () => {
  const onRows = vi.fn();
  render(<Harness start={[{ attribute: 'name', value: '' }]} onRows={onRows} />);
  fireEvent.change(valueInput(1).getElement(), { target: { value: 'Ann' } });
  expect(onRows).toHaveBeenLastCalledWith([{ attribute: 'name', value: 'Ann' }]);
});

it('draws a fixed attribute as text, not a choice, and gives a row that is not removable no remove control', () => {
  render(
    <AttributeRows
      rows={[
        { attribute: 'email', value: 'a@example.com' },
        { attribute: 'name', value: 'A' },
      ]}
      schema={SCHEMA}
      isFixed={(attribute) => attribute === 'email' || attribute === 'name'}
      isRemovable={(attribute) => attribute !== 'email'}
      onChange={vi.fn()}
    />,
  );
  expect(createWrapper(document.body).findAllSelects()).toHaveLength(0);
  expect(field(1, 1).findControl()?.getElement()).toHaveTextContent('email');
  expect(editor().findRow(1)?.findRemoveButton()).toBeNull();
  expect(editor().findRow(2)?.findRemoveButton()?.getElement()).toHaveAccessibleName('Remove attribute name');
});

it("draws a Boolean attribute's value as a choice of true and false, and any other as free text", () => {
  const onChange = vi.fn();
  render(
    <AttributeRows
      rows={[
        { attribute: 'email_verified', value: 'true' },
        { attribute: 'name', value: 'A' },
      ]}
      schema={[...SCHEMA, { name: 'email_verified', type: 'Boolean', mutable: true }]}
      onChange={onChange}
    />,
  );
  expect(valueInput(2).getElement()).toHaveValue('A');
  expect(field(1, 2).findControl()?.findInput()).toBeNull();
  const choice = field(1, 2).findControl()?.findSelect();
  if (!choice) throw new Error('No choice');
  expect(choice.findTrigger().getElement()).toHaveTextContent('true');
  choice.openDropdown();
  expect(
    choice
      .findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent),
  ).toEqual(['true', 'false']);
  choice.selectOptionByValue('false');
  expect(onChange).toHaveBeenLastCalledWith([
    { attribute: 'email_verified', value: 'false' },
    { attribute: 'name', value: 'A' },
  ]);
});
