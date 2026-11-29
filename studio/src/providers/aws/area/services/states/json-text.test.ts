import { describe, expect, it } from 'vitest';

import { definitionError, formatJson, NOT_JSON_TO_FORMAT, readingText } from './json-text';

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
