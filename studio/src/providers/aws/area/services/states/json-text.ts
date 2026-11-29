// The JSON texts of the Step Functions screens (issue 86, requirement S3 and S6; design "What is shared"): a text the
// emulator stores, shown for reading indented by two spaces, while its copy gives the text exactly as stored. A text
// that does not parse as JSON is shown as given.

/** What a reading view shows of a stored text, and what its copy gives. */
export interface ReadingText {
  /** The text indented by two spaces, or as given when it does not parse. */
  shown: string;
  /** The text exactly as the emulator stores it. */
  copied: string;
}

/** `stored` for reading: indented when it parses as JSON, as given when it does not; its copy unchanged. */
export function readingText(stored: string): ReadingText {
  let shown = stored;
  try {
    shown = JSON.stringify(JSON.parse(stored), null, 2);
  } catch {
    // Not JSON: shown as given.
  }
  return { shown, copied: stored };
}

/** "Format" of a field's text: indented by two spaces when it parses as JSON; unchanged, and said so, when not. */
export type FormattedText = { formatted: true; text: string } | { formatted: false; text: string };

/** `typed` indented by two spaces when it parses as JSON, else as typed. */
export function formatJson(typed: string): FormattedText {
  try {
    return { formatted: true, text: JSON.stringify(JSON.parse(typed), null, 2) };
  } catch {
    return { formatted: false, text: typed };
  }
}

/** What "Format" says of a text that does not parse. */
export const NOT_JSON_TO_FORMAT = 'The text is not JSON, so it was not formatted.';

/** What is wrong with a definition before anything is sent: empty, or not JSON; `undefined` when neither. */
export function definitionError(definition: string): string | undefined {
  if (definition.trim() === '') {
    return 'Enter a definition.';
  }
  try {
    JSON.parse(definition);
  } catch {
    return 'The definition is not JSON.';
  }
  return undefined;
}
