import { describe, expect, it } from 'vitest';

import type { KmsKeyChoice } from '../../components/kms-key-choices';

import {
  DISPLAY_NAME_TOO_LONG,
  displayNameMessage,
  FIFO_NAME_ENDING,
  NAME_CHARACTERS,
  NAME_EMPTY,
  NAME_TOO_LONG,
  keyMatches,
  MAX_TAGS_REASON,
  STANDARD_NAME_ENDING,
  tagDraftMessages,
  topicNameMessage,
} from './topic-form';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';

/** `length` characters of letters, digits, `-` and `_`. */
function nameOf(length: number): string {
  return ALPHABET.repeat(Math.ceil(length / ALPHABET.length)).slice(0, length);
}

describe('topicNameMessage, a standard topic', () => {
  it.each([
    ['empty', '', NAME_EMPTY],
    ['257 characters', nameOf(257), NAME_TOO_LONG],
    ['a space', 'my topic', NAME_CHARACTERS],
    ['a period', 'my.topic', NAME_CHARACTERS],
    ['é', 'café', NAME_CHARACTERS],
    ['ending .fifo', 'orders.fifo', STANDARD_NAME_ENDING],
  ])('%s → its message', (_, name, message) => {
    expect(topicNameMessage(name, 'standard')).toBe(message);
  });

  it('256 letters, digits, - and _ → none', () => {
    const name = nameOf(256);
    expect(name).toHaveLength(256);
    expect(name).toMatch(/-/);
    expect(name).toMatch(/_/);
    expect(topicNameMessage(name, 'standard')).toBeUndefined();
  });
});

describe('topicNameMessage, a FIFO topic', () => {
  it.each([
    ['not ending .fifo', 'orders', FIFO_NAME_ENDING],
    ['a character outside the alphabet before .fifo', 'my orders.fifo', NAME_CHARACTERS],
    ['a period before .fifo', 'my.orders.fifo', NAME_CHARACTERS],
    ['257 characters with the ending', `${nameOf(252)}.fifo`, NAME_TOO_LONG],
  ])('%s → its message', (_, name, message) => {
    expect(topicNameMessage(name, 'fifo')).toBe(message);
  });

  it('a.fifo → none; 256 characters with the ending → none', () => {
    expect(topicNameMessage('a.fifo', 'fifo')).toBeUndefined();
    expect(topicNameMessage(`${nameOf(251)}.fifo`, 'fifo')).toBeUndefined();
  });

  it('empty → "Enter a name."', () => {
    expect(topicNameMessage('', 'fifo')).toBe(NAME_EMPTY);
  });
});

describe('displayNameMessage', () => {
  it('101 characters → its message; 100 and empty → none', () => {
    expect(displayNameMessage('x'.repeat(101))).toBe(DISPLAY_NAME_TOO_LONG);
    expect(displayNameMessage('x'.repeat(100))).toBeUndefined();
    expect(displayNameMessage('')).toBeUndefined();
  });
});

describe('keyMatches, the key a topic reports', () => {
  const listed: KmsKeyChoice = {
    id: 'abc',
    arn: 'arn:aws:kms:us-east-1:000000000000:key/abc',
    aliases: ['alias/orders', 'alias/other'],
  };

  it.each([
    ['its ARN', 'arn:aws:kms:us-east-1:000000000000:key/abc'],
    ['its id', 'abc'],
    ['an alias', 'alias/other'],
    ['an alias ARN', 'arn:aws:kms:us-east-1:000000000000:alias/orders'],
  ])('%s → the key', (_, value) => {
    expect(keyMatches(listed, value)).toBe(true);
  });

  it.each([['alias/missing'], ['arn:aws:kms:us-east-1:000000000000:key/xyz'], ['ab'], ['']])(
    '"%s" → not the key',
    (value) => {
      expect(keyMatches(listed, value)).toBe(false);
    },
  );
});

describe('tagDraftMessages, the tag a topic saves', () => {
  const held = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ key: `k${String(index)}`, value: '' }));

  it('a blank draft → nothing yet; a valid tag, an empty value and an AWS: key in capitals → nothing', () => {
    expect(tagDraftMessages([], { key: '', value: '' })).toEqual({});
    expect(tagDraftMessages([], { key: 'a', value: '' })).toEqual({});
    expect(tagDraftMessages([], { key: 'AWS:x', value: 'v' })).toEqual({});
    expect(tagDraftMessages([], { key: 'k'.repeat(128), value: 'v'.repeat(256) })).toEqual({});
  });

  it.each([
    ['no key but a value', { key: '', value: 'v' }, { key: 'Enter a key.' }],
    ['an aws: key', { key: 'aws:x', value: 'v' }, { key: 'A key cannot begin with “aws:”.' }],
    ['a key of 129', { key: 'k'.repeat(129), value: '' }, { key: 'A key can have up to 128 characters.' }],
    ['a value of 257', { key: 'k', value: 'v'.repeat(257) }, { value: 'A value can have up to 256 characters.' }],
  ])('%s → its message', (_, draft, messages) => {
    expect(tagDraftMessages([], draft)).toEqual(messages);
  });

  it('fifty held → a new key is the 51st and is refused; a held key replaces its value and is not', () => {
    expect(tagDraftMessages(held(50), { key: 'new', value: '' })).toEqual({ key: MAX_TAGS_REASON });
    expect(tagDraftMessages(held(50), { key: 'k7', value: 'x' })).toEqual({});
    expect(tagDraftMessages(held(49), { key: 'new', value: '' })).toEqual({});
  });
});
