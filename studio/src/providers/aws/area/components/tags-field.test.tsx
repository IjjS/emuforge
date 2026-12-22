import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { checkTagRows, type TagRow, type TagRowError, type TagRowsCheck } from '../lib/tag-rows';
import { TagsField, type TagsFieldRef } from './tags-field';

function TestForm({ onChange }: { onChange: (rows: TagRow[]) => void }) {
  const tags = useRef<TagsFieldRef>(null);
  const [rows, setRows] = useState<TagRow[]>([]);
  const [errors, setErrors] = useState<(TagRowError | undefined)[]>();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const check = checkTagRows(rows);
        setErrors(check.errors);
        if (check.firstInvalid !== undefined) tags.current?.focusKey(check.firstInvalid);
      }}
    >
      <TagsField
        ref={tags}
        rows={rows}
        errors={errors}
        onChange={(next) => {
          setRows(next);
          onChange(next);
        }}
      />
      <button type="submit">Create</button>
    </form>
  );
}

it('starts with the optional tags heading, Add tag and no rows', () => {
  render(<TestForm onChange={vi.fn()} />);
  expect(screen.getByRole('heading', { name: 'Tags - optional' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add tag' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('adds and removes a row without constraint text and hands the form the changed rows', () => {
  const onChange = vi.fn();
  const { container } = render(<TestForm onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  expect(screen.getByRole('textbox', { name: 'Key' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Value - optional' })).toBeInTheDocument();
  const fields = createWrapper(container).findAttributeEditor()?.findRows()[0];
  expect(fields?.findField(1)?.findConstraint()).toBeNull();
  expect(fields?.findField(2)?.findConstraint()).toBeNull();
  expect(onChange).toHaveBeenLastCalledWith([{ key: '', value: '' }]);

  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(onChange).toHaveBeenLastCalledWith([]);
});

it('shows a failing row message at its key and focuses that key when the form checks', () => {
  render(<TestForm onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Value - optional' }), { target: { value: 'dev' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));

  const key = screen.getByRole('textbox', { name: 'Key' });
  expect(key).toHaveAccessibleDescription('Enter a key.');
  expect(key).toHaveFocus();
});

const LIMIT_REASON = 'A bucket can have up to 50 tags.';

function givenRows(count: number): TagRow[] {
  return Array.from({ length: count }, (_, at) => ({ key: `key${String(at + 1)}`, value: 'v' }));
}

function LimitedField({ start, maxRows }: { start: number; maxRows?: number | undefined }) {
  const [rows, setRows] = useState<TagRow[]>(() => givenRows(start));
  return (
    <TagsField
      rows={rows}
      onChange={setRows}
      maxRows={maxRows}
      maxRowsReason={maxRows === undefined ? undefined : LIMIT_REASON}
    />
  );
}

function keyFields() {
  return screen.queryAllByRole('textbox', { name: 'Key' });
}

function addTag(): HTMLElement {
  return screen.getByRole('button', { name: 'Add tag' });
}

it('with a limit of fifty, forty-nine rows leave "Add tag" available and show no reason', () => {
  render(<LimitedField start={49} maxRows={50} />);
  expect(keyFields()).toHaveLength(49);
  expect(addTag()).not.toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByText(LIMIT_REASON)).toBeNull();
});

it('with a limit of fifty, "Add tag" at forty-nine makes fifty rows, then "Add tag" is unavailable with the reason', () => {
  render(<LimitedField start={49} maxRows={50} />);
  fireEvent.click(addTag());
  expect(keyFields()).toHaveLength(50);
  expect(addTag()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText(LIMIT_REASON)).toBeInTheDocument();

  fireEvent.click(addTag());
  expect(keyFields()).toHaveLength(50);
});

it('with no limit, "Add tag" stays available past fifty rows', () => {
  render(<LimitedField start={50} />);
  fireEvent.click(addTag());
  fireEvent.click(addTag());
  expect(keyFields()).toHaveLength(52);
  expect(addTag()).not.toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByText(LIMIT_REASON)).toBeNull();
});

function CheckedValueField() {
  const tags = useRef<TagsFieldRef>(null);
  const [rows, setRows] = useState<TagRow[]>([{ key: 'big', value: 'v'.repeat(257) }]);
  const [check, setCheck] = useState<TagRowsCheck>();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const checked = checkTagRows(rows, undefined, { lengths: true });
        setCheck(checked);
        if (checked.firstInvalid === undefined) return;
        if (checked.valueErrors[checked.firstInvalid] === undefined) {
          tags.current?.focusKey(checked.firstInvalid);
        } else {
          tags.current?.focusValue(checked.firstInvalid);
        }
      }}
    >
      <TagsField ref={tags} rows={rows} onChange={setRows} errors={check?.errors} valueErrors={check?.valueErrors} />
      <button type="submit">Create</button>
    </form>
  );
}

it('shows a value over the limit at its value field and focuses that field when the form checks', () => {
  render(<CheckedValueField />);
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));

  const value = screen.getByRole('textbox', { name: 'Value - optional' });
  expect(value).toHaveAccessibleDescription('A value can have up to 256 characters.');
  expect(value).toHaveFocus();
  expect(screen.getByRole('textbox', { name: 'Key' })).not.toHaveAccessibleDescription();
});

function FocusValueHarness() {
  const tags = useRef<TagsFieldRef>(null);
  const rows: TagRow[] = [
    { key: 'a', value: '1' },
    { key: 'b', value: '2' },
  ];
  return (
    <>
      <TagsField ref={tags} rows={rows} onChange={vi.fn()} />
      <button type="button" onClick={() => tags.current?.focusValue(1)}>
        Focus second value
      </button>
    </>
  );
}

it('focusValue moves the focus to the value field of that row', () => {
  render(<FocusValueHarness />);
  fireEvent.click(screen.getByRole('button', { name: 'Focus second value' }));
  expect(screen.getAllByRole('textbox', { name: 'Value - optional' })[1]).toHaveFocus();
});

it('uses the supplied heading and button text with the same limit and row behavior', () => {
  function ResourceTags() {
    const [rows, setRows] = useState(() => givenRows(49));
    return (
      <TagsField
        header="Resource tags"
        addButtonText="Add resource tag"
        rows={rows}
        onChange={setRows}
        maxRows={50}
        maxRowsReason={LIMIT_REASON}
      />
    );
  }
  render(<ResourceTags />);
  expect(screen.getByRole('heading', { name: 'Resource tags' })).toBeInTheDocument();
  const add = screen.getByRole('button', { name: 'Add resource tag' });

  fireEvent.click(add);
  expect(keyFields()).toHaveLength(50);
  expect(keyFields()[49]).toHaveValue('');
  const lastKey = keyFields()[49];
  if (lastKey === undefined) throw new Error('Expected the new key field');
  fireEvent.change(lastKey, { target: { value: 'new' } });
  expect(keyFields()[49]).toHaveValue('new');
  expect(add).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText(LIMIT_REASON)).toBeInTheDocument();

  const remove = screen.getAllByRole('button', { name: 'Remove' })[49];
  if (remove === undefined) throw new Error('Expected the new row’s remove button');
  fireEvent.click(remove);
  expect(keyFields()).toHaveLength(49);
  expect(add).not.toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByText(LIMIT_REASON)).toBeNull();
});

it('numbers opted-in removals for identical rows, removes the chosen row and renumbers survivors', () => {
  const identical = { key: 'same', value: '' };
  function NumberedField() {
    const [rows, setRows] = useState([identical, identical, { key: 'last', value: 'last value' }]);
    return <TagsField rows={rows} onChange={setRows} numberRemoveButtons />;
  }
  const { container } = render(<NumberedField />);
  const editor = createWrapper(container).findAttributeEditor();
  expect(editor?.findRows()).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag 2' }));
  expect(screen.queryByRole('button', { name: 'Remove tag 3' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Remove tag 1' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove tag 2' })).toBeVisible();
  expect(keyFields().map((field) => (field as HTMLInputElement).value)).toEqual(['same', 'last']);
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag 2' }));
  expect(keyFields().map((field) => (field as HTMLInputElement).value)).toEqual(['same']);
});
