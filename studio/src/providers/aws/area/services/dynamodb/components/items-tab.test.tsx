import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { assert, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { getItem, readItems, type Item, type Table } from '../api';
import { useItemsExplorer } from './items-explorer';
import { ItemsTab } from './items-tab';

vi.mock('../api', { spy: true });

const table: Table = {
  name: 'items',
  status: 'ACTIVE',
  partitionKey: { name: 'pk', type: 'S' },
  indexes: [],
  capacity: { mode: 'on-demand' },
  stream: { enabled: false },
};
const sortedTable: Table = { ...table, sortKey: { name: 'sk', type: 'S' } };
const connection: AreaConnection = {
  engineOrigin: 'http://127.0.0.1:9681',
  result: {
    kind: 'connected',
    checkedAt: 1,
    emulator: { port: 9682, endpoint: 'https://127.0.0.1:9682' },
  },
};
const singleSpaceItem: Item = { pk: { S: 'p' }, sk: { S: 'a b' } };
const twoSpaceItem: Item = { pk: { S: 'p' }, sk: { S: 'a  b' } };
const singleSpaceKey = 'partition key pk = "p", sort key sk = "a b"';
const twoSpaceKey = String.raw`partition key pk = "p", sort key sk = "a\u0020\u0020b"`;

beforeEach(() => vi.resetAllMocks());

function InArea({ table }: { table: Table }) {
  const root = useRef<HTMLDivElement>(null);
  const explorer = useItemsExplorer(table, connection);
  const [selection, setSelection] = useState<readonly string[]>([]);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>
        <ItemsTab
          table={table}
          explorer={explorer}
          connection={connection}
          selection={selection}
          onSelectionChange={setSelection}
        />
      </AreaRootContext>
    </div>
  );
}

async function open(table: Table, items: Item[]) {
  vi.mocked(readItems).mockResolvedValue({ items });
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <InArea table={table} />
    </QueryClientProvider>,
  );
  const itemsTable = createWrapper(container).findTable();
  assert(itemsTable);
  await waitFor(() => expect(itemsTable.findRows()).toHaveLength(items.length));
  return itemsTable;
}

function itemButton(itemsTable: Awaited<ReturnType<typeof open>>, row: number) {
  const button = itemsTable.findBodyCell(row, 2)?.findLink()?.getElement();
  assert(button);
  expect(button).toHaveRole('button');
  return button;
}

it('distinguishes sort keys with repeated spaces in the cells, opening buttons, and selection controls', async () => {
  const itemsTable = await open(sortedTable, [singleSpaceItem, twoSpaceItem]);

  for (const [row, key] of [
    [1, singleSpaceKey],
    [2, twoSpaceKey],
  ] as const) {
    expect(itemButton(itemsTable, row)).toHaveAccessibleName(`Edit item with ${key}`);
    const checkbox = itemsTable.findRowSelectionArea(row)?.findCheckbox()?.findNativeInput().getElement();
    expect(checkbox).toHaveRole('checkbox');
    expect(checkbox).toHaveAccessibleName(`Select item with ${key}`);
  }
  const cell = itemsTable.findBodyCell(2, 3)?.getElement();
  assert(cell);
  expect(cell).toHaveRole('cell');
  expect(cell).toHaveAccessibleName('S a\\u0020\\u0020b');
  expect(within(cell).getByText('a  b', { normalizer: (text) => text })).toBeVisible();
  expect(within(cell).getByText('(a\\u0020\\u0020b)')).toBeVisible();
});

it('distinguishes a key containing literal escape notation from the key with repeated spaces', async () => {
  const itemsTable = await open(table, [{ pk: { S: 'a b (a\\u0020\\u0020b)' } }, { pk: { S: 'a  b' } }]);

  expect(itemButton(itemsTable, 2)).toHaveAccessibleName(
    String.raw`Edit item with partition key pk = "a\u0020\u0020b"`,
  );
  expect(itemButton(itemsTable, 1)).toHaveAccessibleName(
    String.raw`Edit item with partition key pk = "a b (a\\u0020\\u0020b)"`,
  );
});

it('opens the editor for the item whose sort key has two spaces', async () => {
  vi.mocked(getItem).mockResolvedValue(twoSpaceItem);
  const itemsTable = await open(sortedTable, [singleSpaceItem, twoSpaceItem]);

  const button = itemButton(itemsTable, 2);
  expect(button).toHaveAccessibleName(`Edit item with ${twoSpaceKey}`);
  await userEvent.click(button);
  const heading = `Edit item with ${twoSpaceKey} in items`;
  const dialog = await screen.findByRole('dialog', { name: heading });
  expect(dialog).toHaveRole('dialog');
  expect(dialog).toHaveAccessibleName(heading);
  expect(vi.mocked(getItem)).toHaveBeenCalledExactlyOnceWith(
    connection.engineOrigin,
    sortedTable.name,
    { partition: sortedTable.partitionKey, sort: sortedTable.sortKey },
    twoSpaceItem,
    expect.any(AbortSignal),
  );
  const field = within(dialog).getByRole<HTMLTextAreaElement>('textbox', { name: 'Item' });
  assert(field);
  expect(field).toHaveRole('textbox');
  expect(field).toHaveAccessibleName('Item');
  expect(JSON.parse(field.value)).toEqual(twoSpaceItem);
});

it('draws a single key without hidden whitespace as the attribute type and value', async () => {
  const itemsTable = await open(table, [{ pk: { S: 'a b' } }]);

  const button = itemButton(itemsTable, 1);
  expect(button).toHaveAccessibleName('Edit item with partition key pk = "a b"');
  expect(button.textContent).toBe('S a b');
});

it.each([
  ['Scan', 'table'],
  ['Scan', 'index'],
  ['Query', 'table'],
  ['Query', 'index'],
] as const)('%s on the %s orders columns by the applied filter on each page', async (operation, target) => {
  const indexedTable: Table = {
    ...sortedTable,
    indexes: [
      { name: 'by-gpk', kind: 'global', partitionKey: { name: 'gpk', type: 'S' }, projection: { type: 'ALL' } },
    ],
  };
  const first: Item = { ...singleSpaceItem, z: { S: 'z' }, a: { S: 'a' }, B: { S: 'B' }, b: { S: 'b' } };
  const second: Item = { ...twoSpaceItem, a: { S: 'a' }, c: { S: 'c' }, D: { S: 'D' } };
  const itemsTable = await open(indexedTable, [first]);
  vi.mocked(readItems).mockImplementation(async (_endpoint, request, start) =>
    start !== undefined ? { items: [second] } : { items: [first], ...(request.filter ? { next: first } : {}) },
  );
  const form = within(screen.getByRole('form', { name: 'Read items' }));
  const run = () => fireEvent.click(form.getByRole('button', { name: 'Run' }));
  const headers = () =>
    (itemsTable.findColumnHeaders() ?? [])
      .map((header) => header.getElement())
      .filter((header) => header.querySelector('input') === null)
      .map((header) => header.textContent);

  expect(headers()).toEqual(['pk', 'sk', 'B', 'a', 'b', 'z']);
  if (target === 'index') {
    const select = createWrapper(document.body)
      .findAllFormFields()
      .find((field) => field.findLabel()?.getElement().textContent === 'Table or index')
      ?.findControl()
      ?.findSelect();
    assert(select);
    select.openDropdown();
    select.selectOptionByValue('by-gpk');
  }
  if (operation === 'Query') {
    fireEvent.click(form.getByRole('button', { name: 'Query' }));
    fireEvent.change(form.getByRole('textbox', { name: target === 'index' ? 'gpk (String)' : 'pk (String)' }), {
      target: { value: 'p' },
    });
  }
  const name = (row: number) => form.getByRole('textbox', { name: `Attribute name, condition ${String(row)}` });
  for (const [position, attribute] of ['z', 'missing', 'a', 'z', 'sk'].entries()) {
    fireEvent.click(form.getByRole('button', { name: 'Add condition' }));
    fireEvent.change(name(position + 1), { target: { value: attribute } });
  }
  run();
  await waitFor(() => expect(headers()).toEqual(['pk', 'sk', 'z', 'a', 'B', 'b']));
  expect(vi.mocked(readItems).mock.lastCall?.[1]).toMatchObject({
    read: { kind: operation === 'Scan' ? 'scan' : 'query' },
    ...(target === 'index' ? { index: 'by-gpk' } : { table: indexedTable.name }),
  });

  fireEvent.change(name(1), { target: { value: 'b' } });
  expect(headers()).toEqual(['pk', 'sk', 'z', 'a', 'B', 'b']);
  itemsTable.findPagination()?.findNextPageButton().click();
  await waitFor(() => expect(headers()).toEqual(['pk', 'sk', 'a', 'D', 'c']));

  for (let row = 5; row > 0; row -= 1) {
    fireEvent.click(form.getByRole('button', { name: `Remove condition ${String(row)}` }));
  }
  run();
  await waitFor(() => expect(headers()).toEqual(['pk', 'sk', 'B', 'a', 'b', 'z']));
});

it('preserves unusual names and exact String, Number and Binary values in table key order', async () => {
  const number = '123456789012345678901234567890.01234567';
  const name = ' pk\t';
  const unusual = { ...table, partitionKey: { name, type: 'S' }, sortKey: { name: 'sk', type: 'N' } };
  const itemsTable = await open(unusual, [
    { sk: { N: number }, status: { S: 'shared' }, [name]: { S: ' a\t", = \\ ' } },
    { sk: { N: '2' }, status: { S: 'shared' }, [name]: { S: ' a\t", = \\ ' } },
  ]);
  const key = String.raw`partition key "\u0020pk\t" = "\u0020a\t\", = \\\u0020", sort key sk = `;
  expect(itemButton(itemsTable, 1)).toHaveAccessibleName(`Edit item with ${key}${number}`);
  expect(itemButton(itemsTable, 2)).toHaveAccessibleName(`Edit item with ${key}2`);
  expect(itemsTable.findRowSelectionArea(1)?.findCheckbox()?.findNativeInput().getElement()).toHaveAccessibleName(
    `Select item with ${key}${number}`,
  );
  expect(itemsTable.findRowSelectionArea(2)?.findCheckbox()?.findNativeInput().getElement()).toHaveAccessibleName(
    `Select item with ${key}2`,
  );
  expect(itemsTable.findBodyCell(1, 3)?.getElement()).toHaveTextContent(`N ${number}`);
});

it('shows a binary key as prefixed, unquoted base64', async () => {
  const itemsTable = await open({ ...table, partitionKey: { name: 'blob', type: 'B' } }, [
    { blob: { B: new Uint8Array([1, 2]) } },
  ]);
  expect(itemButton(itemsTable, 1)).toHaveAccessibleName('Edit item with partition key blob = binary AQI=');
  expect(itemsTable.findRowSelectionArea(1)?.findCheckbox()?.findNativeInput().getElement()).toHaveAccessibleName(
    'Select item with partition key blob = binary AQI=',
  );
  expect(itemButton(itemsTable, 1)).toHaveTextContent('B AQI=');
});

it('names the selected item beside the actions and clears that summary for a multi-selection', async () => {
  const itemsTable = await open(sortedTable, [singleSpaceItem, twoSpaceItem]);
  const header = itemsTable.findHeaderSlot()?.getElement();
  assert(header);
  const actions = within(header);
  expect(actions.getByRole('button', { name: 'Delete' })).toHaveAttribute('aria-disabled', 'true');

  const first = screen.getByRole('checkbox', { name: `Select item with ${singleSpaceKey}` });
  const second = screen.getByRole('checkbox', { name: `Select item with ${twoSpaceKey}` });
  await userEvent.click(first);
  expect(actions.getByRole('button', { name: `Delete item with ${singleSpaceKey}` })).toHaveTextContent('Delete item');
  expect(header).toHaveTextContent(`Selected item with ${singleSpaceKey}`);

  await userEvent.click(second);
  expect(actions.getByRole('button', { name: 'Delete 2 items' })).toHaveTextContent('Delete 2 items');
  expect(header).not.toHaveTextContent('Selected item with');

  await userEvent.click(first);
  expect(actions.getByRole('button', { name: `Delete item with ${twoSpaceKey}` })).toHaveTextContent('Delete item');
  expect(header).toHaveTextContent(`Selected item with ${twoSpaceKey}`);
  expect(first).not.toBeChecked();
  expect(second).toBeChecked();
});
