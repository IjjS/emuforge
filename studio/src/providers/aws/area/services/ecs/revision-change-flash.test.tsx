import Flashbar from '@cloudscape-design/components/flashbar';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../lib/aws/request';
import type { FlashItem } from '../../components/page-flash';
import { deleteFailureFlash, deleteFlash, deregisterFlash } from './revision-change-flash';

const ENGINE = 'http://127.0.0.1:8311';
const OPERATION = 'DeregisterTaskDefinition';
const other = { kind: 'other', operation: OPERATION, code: 'ClientException', message: 'Unable to describe.' } as const;
const engine = { kind: 'engine-did-not-answer', operation: OPERATION } as const;

function show(result: readonly FlashItem[]) {
  const { container } = render(<Flashbar items={[...result]} />);
  return createWrapper(container).findFlashbar()?.findItems() ?? [];
}

it.each([
  { values: ['web:3'], message: 'Revision web:3 deregistered.' },
  { values: ['web:3', 'web:2', 'web:1'], message: '3 revisions deregistered.' },
])('reports deregistration success as "$message"', ({ values, message }) => {
  const items = show(deregisterFlash({ deregistered: values, failures: [] }, ENGINE));
  expect(items).toHaveLength(1);
  expect(items[0]?.findContent()?.getElement()).toHaveTextContent(message);
});

it.each([
  { values: ['web:3'], message: 'Deletion of revision web:3 requested.' },
  { values: ['web:3', 'web:2'], message: 'Deletion of 2 revisions requested.' },
])('reports deletion success as "$message"', ({ values, message }) => {
  const items = show(deleteFlash({ deleted: values, failures: [] }, ENGINE));
  expect(items).toHaveLength(1);
  expect(items[0]?.findContent()?.getElement()).toHaveTextContent(message);
});

it('shows the successful deletes before the failed revision and displays markup as text', () => {
  const reason = '<strong>Still active</strong>';
  const result = deleteFlash({ deleted: ['web:3', 'web:2'], failures: [{ value: 'web:4', reason }] }, ENGINE);
  const items = show(result);
  expect(result.map(({ type }) => type)).toEqual(['success', 'error']);
  expect(items).toHaveLength(2);
  expect(items[0]?.findContent()?.getElement()).toHaveTextContent('Deletion of 2 revisions requested.');
  expect(items[1]?.findHeader()?.getElement()).toHaveTextContent('Revision web:4 could not be deleted.');
  const content = items[1]?.findContent()?.getElement();
  expect(content).toHaveTextContent(reason);
  expect(content?.querySelector('strong')).toBeNull();
});

it('shows a line for each per-entry delete failure', () => {
  const [item] = show(
    deleteFlash(
      {
        deleted: [],
        failures: [
          { value: 'web:4', reason: 'Still active.' },
          { value: 'web:5', reason: 'MISSING' },
        ],
      },
      ENGINE,
    ),
  );
  expect(item?.findHeader()?.getElement()).toHaveTextContent('2 revisions could not be deleted.');
  expect(Array.from(item?.findContent()?.getElement().children ?? [], (line) => line.textContent)).toEqual([
    'web:4: Still active.',
    'web:5: MISSING',
  ]);
});

it('returns no flash for an empty delete outcome', () => {
  expect(deleteFlash({ deleted: [], failures: [] }, ENGINE)).toEqual([]);
});

it('shows both failure lines without a duplicate React key when the API supplied no ARN for either entry', () => {
  const errors = vi.spyOn(console, 'error');
  const [item] = show(
    deleteFlash(
      {
        deleted: [],
        failures: [
          { value: '-', reason: 'Still active.' },
          { value: '-', reason: 'MISSING' },
        ],
      },
      ENGINE,
    ),
  );

  expect(Array.from(item?.findContent()?.getElement().children ?? [], (line) => line.textContent)).toEqual([
    '-: Still active.',
    '-: MISSING',
  ]);
  expect(errors.mock.calls.some(([message]) => String(message).includes('same key'))).toBe(false);
});

it('preserves the code and message of a single deregister refusal', () => {
  const [item] = show(deregisterFlash({ deregistered: [], failures: [{ value: 'web:3', failure: other }] }, ENGINE));
  expect(item?.findHeader()?.getElement()).toHaveTextContent('Revision web:3 could not be deregistered.');
  expect(item?.findContent()?.getElement()).toHaveTextContent('ClientException: Unable to describe.');
});

it.each<{ failure: RequestFailure; header: string; content?: string }>([
  {
    failure: { kind: 'not-implemented', operation: OPERATION },
    header: 'Not implemented by the emulator',
    content: OPERATION,
  },
  { failure: engine, header: `The EmuForge engine at ${ENGINE} did not answer` },
])('uses the area failure item for a single $failure.kind', ({ failure, header, content }) => {
  const [item] = show(deregisterFlash({ deregistered: [], failures: [{ value: 'web:3', failure }] }, ENGINE));
  expect(item?.findHeader()?.getElement()).toHaveTextContent(header);
  if (content !== undefined) expect(item?.findContent()?.getElement()).toHaveTextContent(content);
});

it('uses one line per deregister request failure', () => {
  const result = deregisterFlash(
    {
      deregistered: [],
      failures: [
        { value: 'web:3', failure: other },
        { value: 'web:2', failure: engine },
      ],
    },
    ENGINE,
  );
  const items = show(result);
  expect(items).toHaveLength(1);
  expect(items[0]?.findHeader()?.getElement()).toHaveTextContent('2 revisions could not be deregistered.');
  expect(Array.from(items[0]?.findContent()?.getElement().children ?? [], (line) => line.textContent)).toEqual([
    'web:3: ClientException: Unable to describe.',
    'web:2: The EmuForge engine did not answer',
  ]);
});

it('reports a refused batch delete on one line per requested revision', () => {
  const [item] = show(deleteFailureFlash(['web:2', 'web:1'], { ...other, operation: 'DeleteTaskDefinitions' }, ENGINE));
  expect(item?.findHeader()?.getElement()).toHaveTextContent('2 revisions could not be deleted.');
  expect(Array.from(item?.findContent()?.getElement().children ?? [], (line) => line.textContent)).toEqual([
    'web:2: ClientException: Unable to describe.',
    'web:1: ClientException: Unable to describe.',
  ]);
});
