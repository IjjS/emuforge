import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ResourceTag } from '../resource-tag-api';
import { TagsTable } from './tags-table';

const text = (element: Element | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function show(tags: readonly ResourceTag[]) {
  const control = { reason: undefined, onPress: vi.fn() };
  const { container } = render(
    <TagsTable
      target="DB instance app-db"
      tags={tags}
      loading={false}
      problem={undefined}
      selectedKey={undefined}
      onSelect={vi.fn()}
      onRefresh={vi.fn()}
      add={control}
      edit={control}
      remove={control}
    />,
  );
  const table = createWrapper(container).findTable();
  const rows = (table?.findRows() ?? []).map((_, row) =>
    [2, 3].map((column) => text(table?.findBodyCell(row + 1, column)?.getElement())),
  );
  return { container, table, rows };
}

describe('"Tags"', () => {
  it('a row each with "Key" and "Value"; no value and the empty string differ, and markup is shown as text', () => {
    const markup = '<b>bold</b><img src=x onerror=alert(1)>';
    const { container, table, rows } = show([
      { key: 'env', value: 'dev' },
      { key: markup, value: markup },
      { key: 'empty', value: '' },
      { key: 'absent' },
    ]);
    expect(
      table
        ?.findColumnHeaders()
        .slice(1)
        .map((header) => text(header.getElement())),
    ).toEqual(['Key', 'Value']);
    expect(rows).toEqual([
      ['env', 'dev'],
      [markup, markup],
      ['empty', 'Empty string'],
      ['absent', 'No value returned'],
    ]);
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('none → "No tags found."', () => {
    show([]);
    expect(screen.getByText('No tags found.')).toBeInTheDocument();
  });
});
