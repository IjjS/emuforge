import type { RequestFailure } from '../../../../../lib/aws/request';
import type { EntryOutcome, OutgoingContent, OutgoingEntry, Published } from './api';
import { base64ToBytes } from './format';

// The publish form of S3's "Publish" tab (issue 536, design task 3; issue 546, R3): the state of one message and of a
// batch, the last result, all kept by the topic's page across its tabs, what the form checks before sending, and what
// it sends.

/** The data types an attribute is sent as. */
export type AttributeType = 'String' | 'String.Array' | 'Number' | 'Binary';

/** One message attribute row: its name, type and value as typed. */
export interface AttributeRow {
  name: string;
  type: AttributeType;
  /** The value as typed: a `Binary` one in base64. */
  value: string;
}

/** One message's text as typed. */
export interface PublishForm {
  message: string;
  /** `json` when the message holds a body per protocol; absent for one body for every protocol. */
  structure?: 'json' | undefined;
  subject: string;
  attributes: readonly AttributeRow[];
  groupId: string;
  deduplicationId: string;
}

/** What the tab sends: one message, or a batch of entries. */
export type PublishMode = 'single' | 'batch';

/** The last publish's outcome: what the emulator answered, or why nothing was published. */
export type PublishResult =
  | { kind: 'published'; published: Published }
  /** A batch's entries by the IDs they were submitted with, whatever the form says since. */
  | { kind: 'batch'; entries: readonly EntryOutcome[] }
  | { kind: 'refused'; failure: RequestFailure; mode: PublishMode };

/** The form as the page opens. */
export const EMPTY_FORM: PublishForm = { message: '', subject: '', attributes: [], groupId: '', deduplicationId: '' };

/** One entry of a batch as typed. */
export interface BatchEntry {
  /** Tells the form's entries apart while their IDs are typed, removed ones included; never sent. */
  key: number;
  id: string;
  form: PublishForm;
}

/** The batch as the page opens: one entry. */
export const EMPTY_BATCH: readonly BatchEntry[] = [{ key: 1, id: '', form: EMPTY_FORM }];

/** The last key given to an entry. */
let lastKey = 1;

/** `entries` with an empty one after them, under a key no entry had before, so it takes nothing over from a removed one. */
export function withNewEntry(entries: readonly BatchEntry[]): BatchEntry[] {
  lastKey += 1;
  return [...entries, { key: lastKey, id: '', form: EMPTY_FORM }];
}

// ---------------------------------------------------------------------------------------------------------------
// What the form checks before it sends `Publish` (design task 3 step 3), with the requirement's messages.

export const ENTER_MESSAGE = 'Enter a message.';
export const ENTER_NAME = 'Enter a name.';
export const ENTER_VALUE = 'Enter a value.';
export const INVALID_BASE64 = 'Enter a valid base64 value.';
export const NAME_USED = 'This name is already used.';
export const ENTER_GROUP_ID = 'Enter a message group ID.';
export const ENTER_DEDUPLICATION_ID = 'Enter a message deduplication ID.';
export const ENTER_ENTRY_ID = 'Enter an entry ID.';
export const ENTRY_ID_USED = 'This ID is already used.';
export const NO_ENTRIES = 'Add at least one entry.';

/** What the topic asks of a message. */
export interface PublishRules {
  fifo: boolean;
  contentBasedDeduplication: boolean;
}

/** One attribute row's messages. */
export interface AttributeFaults {
  name?: string;
  value?: string;
}

/** The form's messages; a field without one is absent. */
export interface PublishFaults {
  message?: string;
  /** One entry per row, in the rows' order; a row without fault is `{}`. */
  attributes: AttributeFaults[];
  groupId?: string;
  deduplicationId?: string;
}

/** A message's fields in the order the form shows them: where the focus goes at a fault. */
export type PublishField =
  | { field: 'message' }
  | { field: 'attribute'; row: number; part: 'name' | 'value' }
  | { field: 'groupId' }
  | { field: 'deduplicationId' };

/** What is wrong with `form` for a topic of `rules`. */
export function publishFaults(form: PublishForm, rules: PublishRules): PublishFaults {
  const faults: PublishFaults = { attributes: [] };
  if (form.message === '') {
    faults.message = ENTER_MESSAGE;
  }
  const seen = new Set<string>();
  for (const row of form.attributes) {
    const fault: AttributeFaults = {};
    if (row.name === '') {
      fault.name = ENTER_NAME;
    } else if (seen.has(row.name)) {
      fault.name = NAME_USED;
    } else {
      seen.add(row.name);
    }
    if (row.value === '') {
      fault.value = ENTER_VALUE;
    } else if (row.type === 'Binary' && base64ToBytes(row.value) === undefined) {
      fault.value = INVALID_BASE64;
    }
    faults.attributes.push(fault);
  }
  if (rules.fifo) {
    if (form.groupId === '') {
      faults.groupId = ENTER_GROUP_ID;
    }
    if (form.deduplicationId === '' && !rules.contentBasedDeduplication) {
      faults.deduplicationId = ENTER_DEDUPLICATION_ID;
    }
  }
  return faults;
}

/** The first field at fault, in the form's order; `undefined` when the form may be sent. */
export function firstFault(faults: PublishFaults): PublishField | undefined {
  if (faults.message !== undefined) {
    return { field: 'message' };
  }
  for (const [row, fault] of faults.attributes.entries()) {
    if (fault.name !== undefined) {
      return { field: 'attribute', row, part: 'name' };
    }
    if (fault.value !== undefined) {
      return { field: 'attribute', row, part: 'value' };
    }
  }
  if (faults.groupId !== undefined) {
    return { field: 'groupId' };
  }
  if (faults.deduplicationId !== undefined) {
    return { field: 'deduplicationId' };
  }
  return undefined;
}

/** One entry's messages. */
export interface EntryFaults extends PublishFaults {
  id?: string;
}

/** What is wrong with the entries of a batch for a topic of `rules`: one item per entry, in their order. */
export function batchFaults(entries: readonly BatchEntry[], rules: PublishRules): EntryFaults[] {
  const seen = new Set<string>();
  return entries.map(({ id, form }) => {
    const faults: EntryFaults = publishFaults(form, rules);
    if (id === '') {
      faults.id = ENTER_ENTRY_ID;
    } else if (seen.has(id)) {
      faults.id = ENTRY_ID_USED;
    }
    seen.add(id);
    return faults;
  });
}

/** The first field at fault in a batch: the entry's place, and its ID or one of its message's fields. */
export function firstBatchFault(
  faults: readonly EntryFaults[],
): { entry: number; field: { field: 'id' } | PublishField } | undefined {
  for (const [entry, own] of faults.entries()) {
    const field = own.id === undefined ? firstFault(own) : ({ field: 'id' } as const);
    if (field !== undefined) {
      return { entry, field };
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// What is sent, of a form without fault

/** The message `form` sends to a topic; an empty optional field is left out, and the JSON and array texts are as typed. */
export function contentOf(form: PublishForm, fifo: boolean): OutgoingContent {
  const content: OutgoingContent = { message: form.message };
  if (form.structure !== undefined) {
    content.structure = form.structure;
  }
  if (form.subject !== '') {
    content.subject = form.subject;
  }
  if (form.attributes.length > 0) {
    content.attributes = form.attributes.map(({ name, type, value }) => {
      if (type !== 'Binary') {
        return { name, type, value };
      }
      const bytes = base64ToBytes(value);
      if (bytes === undefined) {
        throw new Error(INVALID_BASE64);
      }
      return { name, type, value: bytes };
    });
  }
  if (fifo) {
    content.groupId = form.groupId;
    if (form.deduplicationId !== '') {
      content.deduplicationId = form.deduplicationId;
    }
  }
  return content;
}

/** The entries a batch sends, in the form's order. */
export function entriesOf(entries: readonly BatchEntry[], fifo: boolean): OutgoingEntry[] {
  return entries.map(({ id, form }) => ({ id, ...contentOf(form, fifo) }));
}
