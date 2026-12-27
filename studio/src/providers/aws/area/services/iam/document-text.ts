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

/** How far a string, a number or a word can be read: the index after it, and whether it is whole there. */
interface Token {
  end: number;
  whole: boolean;
}

/** As much of a number as stands there; it is whole when it ends in a digit. */
const NUMBER_START = /-?(?:(?:0|[1-9]\d*)(?:\.(?:\d+(?:[eE][+-]?\d*)?)?|[eE][+-]?\d*)?)?/y;
/** As much of a string's escape as stands there; `\u` is whole with four digits. */
const ESCAPE_START = /\\(?:["\\/bfnrt]|u[\dA-Fa-f]{0,4})?/y;

/** The index after what the sticky `pattern` matches at `index`. It must match there, if only the empty string. */
function endOfMatch(pattern: RegExp, text: string, index: number): number {
  pattern.lastIndex = index;
  pattern.test(text);
  return pattern.lastIndex;
}

function readString(text: string, start: number): Token {
  let index = start + 1;
  // A character below the space is not allowed in a string.
  while (index < text.length && text.charAt(index) >= ' ') {
    const sign = text.charAt(index);
    if (sign === '"') {
      return { end: index + 1, whole: true };
    }
    if (sign === '\\') {
      const end = endOfMatch(ESCAPE_START, text, index);
      if (end - index < (text.charAt(index + 1) === 'u' ? 6 : 2)) {
        return { end, whole: false };
      }
      index = end;
    } else {
      index += 1;
    }
  }
  return { end: index, whole: false };
}

function readScalar(text: string, start: number): Token {
  const word = ['true', 'false', 'null'].find((known) => known.startsWith(text.charAt(start)));
  if (word === undefined) {
    const end = endOfMatch(NUMBER_START, text, start);
    return { end, whole: end > start && /\d/.test(text.charAt(end - 1)) };
  }
  let length = 1;
  while (length < word.length && text.charAt(start + length) === word.charAt(length)) {
    length += 1;
  }
  return { end: start + length, whole: length === word.length };
}

/**
 * The index of the first character that cannot follow what stands before it in one JSON value. `undefined` when there
 * is none: the text is one JSON value, or it ends before the value does, within a word or a number too, and no
 * character of it is at fault. Read here and not from the message of `JSON.parse`, whose words and position differ
 * between browsers.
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
      if (isKey && sign !== '"') {
        return index;
      }
      const { end, whole } = sign === '"' ? readString(text, index) : readScalar(text, index);
      if (!whole) {
        return end < text.length ? end : undefined;
      }
      index = end;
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
