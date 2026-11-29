import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';

import type { Tag } from '../../../components/tags';
import { tagRowErrors } from '../pool-form';
import { PoolTagsField } from './pool-tags-field';

function Harness({ initial = [], showErrors = true }: { initial?: Tag[]; showErrors?: boolean }) {
  const [tags, setTags] = useState<Tag[]>(initial);
  return <PoolTagsField tags={tags} errors={showErrors ? tagRowErrors(tags) : undefined} onChange={setTags} />;
}

const inputs = () => screen.getAllByRole('textbox');

it('adds a row with "Add tag" and removes it with "Remove"', () => {
  render(<Harness />);
  expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  expect(inputs()).toHaveLength(2);
  fireEvent.change(inputs()[0] as HTMLElement, { target: { value: 'team' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag team' }));
  expect(screen.queryAllByRole('textbox')).toHaveLength(0);
});

const errorAt = (container: HTMLElement, row: number, field: number) =>
  createWrapper(container).findAttributeEditor()?.findRow(row)?.findField(field)?.findError()?.getElement().textContent;

it("shows a row's error at its key or at its value", () => {
  const { container } = render(
    <Harness
      initial={[
        { key: 'aws:x', value: '' },
        { key: 'ok', value: 'v'.repeat(257) },
      ]}
    />,
  );
  expect(errorAt(container, 1, 1)).toBe('A tag key cannot start with aws:.');
  expect(errorAt(container, 1, 2)).toBeUndefined();
  expect(errorAt(container, 2, 1)).toBeUndefined();
  expect(errorAt(container, 2, 2)).toBe('Enter a value of up to 256 characters.');
});

it("shows a key twice as the second key's error", () => {
  const { container } = render(
    <Harness
      initial={[
        { key: 'a', value: '' },
        { key: 'a', value: '' },
      ]}
    />,
  );
  expect(errorAt(container, 1, 1)).toBeUndefined();
  expect(errorAt(container, 2, 1)).toBe('Enter a unique tag key.');
});

it("shows the limit's message when there are more than 50 tags", () => {
  render(<Harness initial={Array.from({ length: 51 }, (_, index) => ({ key: `k${String(index)}`, value: '' }))} />);
  expect(screen.getAllByText('You can add up to 50 tags.').length).toBeGreaterThan(0);
});

it('shows no message before the form is tried', () => {
  const { container } = render(<Harness initial={[{ key: 'aws:x', value: '' }]} showErrors={false} />);
  expect(errorAt(container, 1, 1)).toBeUndefined();
});
