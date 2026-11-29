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
