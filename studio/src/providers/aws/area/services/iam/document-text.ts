// The text of a policy document (issue 535, design "The calls"): as the emulator returns it, percent-encoded once;
// whether a text is one JSON value, the one check Studio makes before sending a document; a JSON text indented for
// reading; and the skeleton a new document starts from.
// A document is untrusted text from the emulator or the user, and is only ever read, never interpreted beyond this.

/** A document as the emulator returns it, percent-decoded once; as it came when it cannot be; empty when absent. */
export function decodeDocument(document: string | undefined): string {
  if (document === undefined) {
    return '';
  }
  try {
    return decodeURIComponent(document);
  } catch {
    return document;
  }
}

/** `text` is one JSON value (an object, a list, a string, a number, …), white space around it allowed. */
export function isOneJsonValue(text: string): boolean {
  if (text.trim() === '') {
    return false;
  }
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The error text of a document that is not one JSON value (requirement, "EmuForge's own text"). */
export const NOT_JSON_TEXT = 'Enter the policy as one JSON value.';

/** The one check Studio makes of a document before it is sent: `undefined` when it is one JSON value. */
export function documentErrorText(text: string): string | undefined {
  return isOneJsonValue(text) ? undefined : NOT_JSON_TEXT;
}

/** Indent valid JSON by two spaces, preserving the spelling and order of its tokens. */
export function indentJson(text: string): string {
  if (!isOneJsonValue(text)) {
    return text;
  }
  // Format the source tokens instead of serializing the parsed value, which can round numbers or reorder keys.
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  let formatted = '';
  let depth = 0;
  const newLine = () => '\n' + '  '.repeat(depth);
  for (const [index, token] of tokens.entries()) {
    switch (token) {
      case '{':
      case '[':
        formatted += token;
        if (tokens[index + 1] !== (token === '{' ? '}' : ']')) {
          depth += 1;
          formatted += newLine();
        }
        break;
      case '}':
      case ']':
        if (tokens[index - 1] !== (token === '}' ? '{' : '[')) {
          depth -= 1;
          formatted += newLine();
        }
        formatted += token;
        break;
      case ',':
        formatted += ',' + newLine();
        break;
      case ':':
        formatted += ': ';
        break;
      default:
        formatted += token;
    }
  }
  return formatted;
}

/** Prepare an existing document for a viewer or a new editor draft. */
export function documentTextForDisplay(text: string): string {
  return /[\r\n][\t ]+\S/.test(text) ? text : indentJson(text);
}

/**
 * The skeleton a new document starts from (requirement, "The skeleton"): a form to fill, not a policy the emulator
 * is claimed to accept as it is.
 */
export const POLICY_SKELETON = JSON.stringify(
  {
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Action: [], Resource: '*' }],
  },
  null,
  2,
);
