// The JSON texts of the Step Functions screens (issue 86, requirement S3 and S6; design "What is shared"): a text the
// emulator stores, shown for reading indented by two spaces, while its copy gives the text exactly as stored. A text
// that does not parse as JSON is shown as given.

/** The tokens of a text that parses as JSON: strings, structure marks and literals, each as written. */
function tokensOf(text: string): string[] {
  const tokens: string[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
      at += 1;
    } else if (char === '"') {
      let end = at + 1;
      while (text.charAt(end) !== '"') end += text.charAt(end) === '\\' ? 2 : 1;
      tokens.push(text.slice(at, end + 1));
      at = end + 1;
    } else if ('{}[],:'.includes(char)) {
      tokens.push(char);
      at += 1;
    } else {
      let end = at;
      while (end < text.length && !' \t\n\r{}[],:"'.includes(text.charAt(end))) end += 1;
      tokens.push(text.slice(at, end));
      at = end;
    }
  }
  return tokens;
}

/**
 * `text` indented by two spaces, or `undefined` when it does not parse as JSON. Only white space changes: each
 * token keeps its text, so a number beyond 2^53, `1.0`, `1e3` and the order of the keys stay as stored.
 */
function indented(text: string): string | undefined {
  try {
    JSON.parse(text);
  } catch {
    return undefined;
  }
  const tokens = tokensOf(text);
  let out = '';
  let depth = 0;
  const line = () => `\n${'  '.repeat(depth)}`;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? '';
    const next = tokens[index + 1];
    if (token === '{' || token === '[') {
      if (next === (token === '{' ? '}' : ']')) {
        out += token + (next ?? '');
        index += 1;
      } else {
        depth += 1;
        out += token + line();
      }
    } else if (token === '}' || token === ']') {
      depth -= 1;
      out += line() + token;
    } else if (token === ',') {
      out += ',' + line();
    } else if (token === ':') {
      out += ': ';
    } else {
      out += token;
    }
  }
  return out;
}

/** What a reading view shows of a stored text, and what its copy gives. */
export interface ReadingText {
  /** The text indented by two spaces, or as given when it does not parse. */
  shown: string;
  /** The text exactly as the emulator stores it. */
  copied: string;
}

/** `stored` for reading: indented when it parses as JSON, as given when it does not; its copy unchanged. */
export function readingText(stored: string): ReadingText {
  return { shown: indented(stored) ?? stored, copied: stored };
}

/** "Format" of a field's text: indented by two spaces when it parses as JSON; unchanged, and said so, when not. */
export type FormattedText = { formatted: true; text: string } | { formatted: false; text: string };

/** `typed` indented by two spaces when it parses as JSON, else as typed. */
export function formatJson(typed: string): FormattedText {
  const text = indented(typed);
  return text === undefined ? { formatted: false, text: typed } : { formatted: true, text };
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

/** The most an input may hold, in bytes of UTF-8: the emulator's own refusal of a larger one is at about 262200. */
export const INPUT_MAX_BYTES = 262144;

/** What is wrong with an execution's input before anything is sent: empty, too large or not JSON; none when fine. */
export function inputError(input: string): string | undefined {
  if (input.trim() === '') {
    return 'Enter an input. It can be any JSON value, such as {}.';
  }
  if (new TextEncoder().encode(input).length > INPUT_MAX_BYTES) {
    return `The input is larger than ${INPUT_MAX_BYTES.toLocaleString('en-US')} bytes.`;
  }
  try {
    JSON.parse(input);
  } catch {
    return 'The input is not JSON.';
  }
  return undefined;
}
