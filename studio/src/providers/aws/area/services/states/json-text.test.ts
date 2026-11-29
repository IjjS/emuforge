import { describe, expect, it } from 'vitest';

import { definitionError, formatJson, INPUT_MAX_BYTES, inputError, NOT_JSON_TO_FORMAT, readingText } from './json-text';

describe('the reading view of a JSON text', () => {
  it('indents a JSON text by two spaces for reading and copies it as given', () => {
    const stored = '{"StartAt":"A","States":{"A":{"Type":"Pass","End":true}}}';
    const text = readingText(stored);
    expect(text.shown).toBe(
      '{\n  "StartAt": "A",\n  "States": {\n    "A": {\n      "Type": "Pass",\n      "End": true\n    }\n  }\n}',
    );
    expect(text.copied).toBe(stored);
  });

  it('shows a text that does not parse as given, and copies it as given', () => {
    const stored = 'not json {';
    expect(readingText(stored)).toEqual({ shown: stored, copied: stored });
  });
});

describe('indenting keeps each token as written', () => {
  const stored = '{"big":12345678901234567890,"2":1.0,"1":1e3,"a":[],"b":{},"c":[1.50,-0.0E+2],"s":"x\\"}, "}';
  const indented =
    '{\n  "big": 12345678901234567890,\n  "2": 1.0,\n  "1": 1e3,\n  "a": [],\n  "b": {},\n  "c": [\n    1.50,\n    -0.0E+2\n  ],\n  "s": "x\\"}, "\n}';

  it('reading shows a number beyond 2^53, an integer-like key, 1.0 and 1e3 as stored', () => {
    expect(readingText(stored)).toEqual({ shown: indented, copied: stored });
  });

  it('"Format" gives them as typed, only the white space changed', () => {
    expect(formatJson(stored)).toEqual({ formatted: true, text: indented });
  });

  it.each(['12345678901234567890', '1.0', '1e3', '[12345678901234567890]'])('a lone %s is kept', (text) => {
    expect(readingText(text).shown).toBe(text.replace('[', '[\n  ').replace(']', '\n]'));
    expect(formatJson(text).text).toBe(text.replace('[', '[\n  ').replace(']', '\n]'));
  });
});

describe('"Format" of a field’s text', () => {
  it('indents a JSON text by two spaces', () => {
    expect(formatJson('{"StartAt":"A","States":{}}')).toEqual({
      formatted: true,
      text: '{\n  "StartAt": "A",\n  "States": {}\n}',
    });
  });

  it('leaves a text that does not parse unchanged, and says it is not JSON', () => {
    expect(formatJson('{"StartAt":')).toEqual({ formatted: false, text: '{"StartAt":' });
    expect(NOT_JSON_TO_FORMAT).toBe('The text is not JSON, so it was not formatted.');
  });
});

describe('a definition before anything is sent', () => {
  it.each([
    ['empty', '', 'Enter a definition.'],
    ['only white space', ' \n ', 'Enter a definition.'],
    ['not JSON', 'not json', 'The definition is not JSON.'],
  ])('%s is the field’s error', (_, text, error) => {
    expect(definitionError(text)).toBe(error);
  });

  it('JSON has no error', () => {
    expect(definitionError('{"StartAt":"A","States":{"A":{"Type":"Pass","End":true}}}')).toBeUndefined();
  });
});

describe("an execution's input before anything is sent", () => {
  it.each(['{"a":1}', '[1,2]', '"s"', '1', 'null', 'true', '{}'])('the JSON value %s has no error', (text) => {
    expect(inputError(text)).toBeUndefined();
  });

  it.each([
    ['empty', '', 'Enter an input. It can be any JSON value, such as {}.'],
    ['only white space', ' \n', 'Enter an input. It can be any JSON value, such as {}.'],
    ['not JSON', '{"a":', 'The input is not JSON.'],
    ['not JSON, plain words', 'hello', 'The input is not JSON.'],
  ])('%s is the field’s error', (_, text, error) => {
    expect(inputError(text)).toBe(error);
  });

  it('262144 bytes in UTF-8 is accepted and 262145 is its error', () => {
    const padded = (bytes: number) => `"${'a'.repeat(bytes - 2)}"`;
    expect(INPUT_MAX_BYTES).toBe(262144);
    expect(inputError(padded(262144))).toBeUndefined();
    expect(inputError(padded(262145))).toBe('The input is larger than 262,144 bytes.');
  });

  it('counts bytes of UTF-8, not characters: a text of é (two bytes each) is over at 131072 of them', () => {
    const accents = (count: number) => `"${'é'.repeat(count)}"`;
    // 2 quotes + 2 bytes each: 131071 é is 262144 bytes, 131072 é is 262146.
    expect(inputError(accents(131071))).toBeUndefined();
    expect(inputError(accents(131072))).toBe('The input is larger than 262,144 bytes.');
  });
});
