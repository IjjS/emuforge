// The text of a policy document (issue 535, design "The calls"): as the emulator returns it, percent-encoded once;
// whether a text is one JSON value, the one check Studio makes before sending a document, and where it stops being one
// (issue 852); a JSON text indented for reading; and the skeleton a new document starts from.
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

const SCALAR = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const ESCAPE = /\\(?:["\\/bfnrt]|u[\dA-Fa-f]{4})/y;

/** The index after what the sticky `pattern` matches at `index`; `undefined` when it does not match there. */
function endOfMatch(pattern: RegExp, text: string, index: number): number | undefined {
  pattern.lastIndex = index;
  return pattern.test(text) ? pattern.lastIndex : undefined;
}

/** The index of the quote that closes the string opened at `start`, or of what cannot be in it, or the text's end. */
function endOfString(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && text.charAt(index) !== '"' && text.charAt(index) >= ' ') {
    if (text.charAt(index) === '\\') {
      const end = endOfMatch(ESCAPE, text, index);
      if (end === undefined) {
        return index;
      }
      index = end;
    } else {
      index += 1;
    }
  }
  return index;
}

/**
 * The index of the first character that cannot follow what stands before it in one JSON value. `undefined` when there
 * is none: the text is one JSON value, or it ends before the value does and no character of it is at fault. Read here
 * and not from the message of `JSON.parse`, whose words and position differ between browsers.
 */
function syntaxErrorIndex(text: string): number | undefined {
  // The sign that closes each open object and list, the innermost last.
  const closers: string[] = [];
  // `first` is a member or the closing sign, after an opening one; `member` is a member alone, after a comma.
  let expected: 'value' | 'first' | 'member' | 'colon' | 'separator' | 'end' = 'value';
  let index = 0;
  while (index < text.length) {
    const sign = text.charAt(index);
    if (' \t\n\r'.includes(sign)) {
      index += 1;
    } else if ((expected === 'first' || expected === 'separator') && sign === closers.at(-1)) {
      closers.pop();
      expected = closers.length === 0 ? 'end' : 'separator';
      index += 1;
    } else if (expected === 'end') {
      return index;
    } else if (expected === 'separator' || expected === 'colon') {
      if (sign !== (expected === 'colon' ? ':' : ',')) {
        return index;
      }
      expected = expected === 'colon' ? 'value' : 'member';
      index += 1;
    } else {
      const isKey: boolean = expected !== 'value' && closers.at(-1) === '}';
      if (!isKey && (sign === '{' || sign === '[')) {
        closers.push(sign === '{' ? '}' : ']');
        expected = 'first';
        index += 1;
        continue;
      }
      if (sign === '"') {
        const end = endOfString(text, index);
        if (text.charAt(end) !== '"') {
          return end < text.length ? end : undefined;
        }
        index = end + 1;
      } else {
        const end = isKey ? undefined : endOfMatch(SCALAR, text, index);
        if (end === undefined) {
          return index;
        }
        index = end;
      }
      expected = isKey ? 'colon' : closers.length === 0 ? 'end' : 'separator';
    }
  }
  return undefined;
}

/**
 * The one check Studio makes of a document before it is sent: `undefined` when it is one JSON value, otherwise the
 * error text, with the line and column of the fault, both from one, when a character of the text is at fault.
 */
export function documentErrorText(text: string): string | undefined {
  if (isOneJsonValue(text)) {
    return undefined;
  }
  const index = syntaxErrorIndex(text);
  if (index === undefined) {
    return NOT_JSON_TEXT;
  }
  const lines = text.slice(0, index).split(/\r\n?|\n/);
  const column = [...(lines.at(-1) ?? '')].length + 1;
  return `${NOT_JSON_TEXT} Line ${String(lines.length)}, column ${String(column)}.`;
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
