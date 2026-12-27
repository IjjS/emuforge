import { describe, expect, it } from 'vitest';

import {
  batchFaults,
  contentOf,
  EMPTY_BATCH,
  EMPTY_FORM,
  ENTER_DEDUPLICATION_ID,
  ENTER_ENTRY_ID,
  ENTER_GROUP_ID,
  ENTER_MESSAGE,
  ENTER_NAME,
  ENTER_VALUE,
  entriesOf,
  ENTRY_ID_USED,
  firstBatchFault,
  firstFault,
  INVALID_BASE64,
  NAME_USED,
  publishFaults,
  withNewEntry,
  type AttributeRow,
  type BatchEntry,
  type PublishForm,
} from './publish-form';

const STANDARD = { fifo: false, contentBasedDeduplication: false };
const FIFO = { fifo: true, contentBasedDeduplication: false };
const FIFO_CBD = { fifo: true, contentBasedDeduplication: true };

const form = (change: Partial<PublishForm>): PublishForm => ({ ...EMPTY_FORM, message: 'hello', ...change });

describe('publishFaults', () => {
  it('an empty message → "Enter a message."', () => {
    const faults = publishFaults(form({ message: '' }), STANDARD);
    expect(faults.message).toBe(ENTER_MESSAGE);
    expect(firstFault(faults)).toEqual({ field: 'message' });
  });

  it('a message alone → no fault', () => {
    const faults = publishFaults(form({}), STANDARD);
    expect(faults).toEqual({ attributes: [] });
    expect(firstFault(faults)).toBeUndefined();
  });

  it('an attribute row without a name or without a value → its message', () => {
    const faults = publishFaults(
      form({
        attributes: [
          { name: '', type: 'String', value: 'red' },
          { name: 'size', type: 'Number', value: '' },
          { name: 'ok', type: 'String', value: 'yes' },
        ],
      }),
      STANDARD,
    );
    expect(faults.attributes).toEqual([{ name: ENTER_NAME }, { value: ENTER_VALUE }, {}]);
    expect(firstFault(faults)).toEqual({ field: 'attribute', row: 0, part: 'name' });
  });

  it('a name used twice → "This name is already used." on the second', () => {
    const faults = publishFaults(
      form({
        attributes: [
          { name: 'color', type: 'String', value: 'red' },
          { name: 'color', type: 'String', value: 'blue' },
        ],
      }),
      STANDARD,
    );
    expect(faults.attributes).toEqual([{}, { name: NAME_USED }]);
    expect(firstFault(faults)).toEqual({ field: 'attribute', row: 1, part: 'name' });
  });

  it('a FIFO topic: no group ID → its message', () => {
    const faults = publishFaults(form({ deduplicationId: 'd1' }), FIFO);
    expect(faults.groupId).toBe(ENTER_GROUP_ID);
    expect(faults.deduplicationId).toBeUndefined();
    expect(firstFault(faults)).toEqual({ field: 'groupId' });
  });

  it('a FIFO topic: no deduplication ID with content-based deduplication off → its message, on → none', () => {
    const off = publishFaults(form({ groupId: 'g1' }), FIFO);
    expect(off.deduplicationId).toBe(ENTER_DEDUPLICATION_ID);
    expect(firstFault(off)).toEqual({ field: 'deduplicationId' });
    const on = publishFaults(form({ groupId: 'g1' }), FIFO_CBD);
    expect(on.deduplicationId).toBeUndefined();
    expect(firstFault(on)).toBeUndefined();
  });

  it('a standard topic → neither ID is asked', () => {
    const faults = publishFaults(form({ groupId: '', deduplicationId: '' }), STANDARD);
    expect(faults.groupId).toBeUndefined();
    expect(faults.deduplicationId).toBeUndefined();
  });
});

const attribute = (change: Partial<AttributeRow>): AttributeRow => ({
  name: 'color',
  type: 'String',
  value: 'red',
  ...change,
});
const batch = (...entries: [id: string, form?: Partial<PublishForm>][]): BatchEntry[] =>
  entries.map(([id, change], index) => ({ key: index + 1, id, form: form(change ?? {}) }));

describe('batchFaults', () => {
  it('each entry is asked for its message, its attribute names and values, and a FIFO topic’s IDs', () => {
    const entries = batch(
      ['a', { message: '' }],
      ['b', { attributes: [attribute({ name: '' }), attribute({}), attribute({ value: '' })] }],
      ['c', { groupId: 'g1', deduplicationId: 'd1' }],
    );
    expect(batchFaults(entries, FIFO)).toEqual([
      { message: ENTER_MESSAGE, attributes: [], groupId: ENTER_GROUP_ID, deduplicationId: ENTER_DEDUPLICATION_ID },
      {
        attributes: [{ name: ENTER_NAME }, {}, { name: NAME_USED, value: ENTER_VALUE }],
        groupId: ENTER_GROUP_ID,
        deduplicationId: ENTER_DEDUPLICATION_ID,
      },
      { attributes: [] },
    ]);
    expect(batchFaults(batch(['a', { groupId: 'g1' }]), FIFO_CBD)).toEqual([{ attributes: [] }]);
    expect(batchFaults(batch(['a']), STANDARD)).toEqual([{ attributes: [] }]);
  });

  it('one attribute name in two entries → no fault', () => {
    const entries = batch(['a', { attributes: [attribute({})] }], ['b', { attributes: [attribute({})] }]);
    const faults = batchFaults(entries, STANDARD);
    expect(faults).toEqual([{ attributes: [{}] }, { attributes: [{}] }]);
    expect(firstBatchFault(faults)).toBeUndefined();
  });

  it('a blank ID and one used before → their messages; distinct IDs, whatever their characters → none', () => {
    const faults = batchFaults(batch(['a'], [''], ['a'], ['']), STANDARD);
    expect(faults.map((each) => each.id)).toEqual([undefined, ENTER_ENTRY_ID, ENTRY_ID_USED, ENTER_ENTRY_ID]);
    expect(firstBatchFault(faults)).toEqual({ entry: 1, field: { field: 'id' } });
    expect(firstBatchFault(batchFaults(batch(['a'], ['A'], ['not valid!']), STANDARD))).toBeUndefined();
  });

  it('the batch opens with one entry; an added one has a key of its own', () => {
    expect(EMPTY_BATCH).toHaveLength(1);
    const keys = withNewEntry(withNewEntry(EMPTY_BATCH).slice(1)).map((entry) => entry.key);
    expect(new Set(keys).size).toBe(2);
    expect(withNewEntry([])).toHaveLength(1);
  });

  it('an entry added after the last one was removed → a key the removed one never had', () => {
    const two = withNewEntry(EMPTY_BATCH);
    const again = withNewEntry(two.slice(0, 1));
    const alone = withNewEntry([]);
    const keys = [...two, ...again.slice(1), ...alone].map((entry) => entry.key);
    expect(new Set(keys).size).toBe(4);
  });
});

describe('what is sent', () => {
  it('Binary → the exact bytes, zero and high ones included', () => {
    const faults = publishFaults(form({ attributes: [attribute({ type: 'Binary', value: 'AP8Q' })] }), STANDARD);
    expect(faults).toEqual({ attributes: [{}] });
    const { attributes } = contentOf(form({ attributes: [attribute({ type: 'Binary', value: 'AP8Q' })] }), false);
    expect(attributes).toEqual([{ name: 'color', type: 'Binary', value: new Uint8Array([0x00, 0xff, 0x10]) }]);
  });

  it.each(['AP8', 'AP8Q=', 'not base64', 'A_8Q'])('Binary %j → "Enter a valid base64 value."', (value) => {
    const faults = publishFaults(form({ attributes: [attribute({ type: 'Binary', value })] }), STANDARD);
    expect(faults.attributes).toEqual([{ value: INVALID_BASE64 }]);
    expect(INVALID_BASE64).toBe('Enter a valid base64 value.');
  });

  it('a String.Array and a JSON by protocol → their text as typed, malformed or not', () => {
    for (const value of ['["a", 1,\n null]', '["a"', ' plain ']) {
      const typed = form({
        message: value,
        structure: 'json',
        attributes: [attribute({ type: 'String.Array', value })],
      });
      expect(firstFault(publishFaults(typed, STANDARD))).toBeUndefined();
      expect(contentOf(typed, false)).toEqual({
        message: value,
        structure: 'json',
        attributes: [{ name: 'color', type: 'String.Array', value }],
      });
    }
  });

  it('entries → in their order by ID, the FIFO IDs only for a FIFO topic', () => {
    const entries = batch(['b', { groupId: 'g1', deduplicationId: 'd1' }], ['a', { groupId: 'g2', subject: 'Hi' }]);
    expect(entriesOf(entries, true)).toEqual([
      { id: 'b', message: 'hello', groupId: 'g1', deduplicationId: 'd1' },
      { id: 'a', message: 'hello', subject: 'Hi', groupId: 'g2' },
    ]);
    expect(entriesOf(entries, false)).toEqual([
      { id: 'b', message: 'hello' },
      { id: 'a', message: 'hello', subject: 'Hi' },
    ]);
  });
});
