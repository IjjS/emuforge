import { describe, expect, it } from 'vitest';

import { readingText } from './json-text';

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
