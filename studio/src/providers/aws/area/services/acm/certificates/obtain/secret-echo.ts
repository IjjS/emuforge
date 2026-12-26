/** A run of the secret of this many UTF-8 bytes, in any of the encodings below, counts as giving it back. */
const WINDOW = 12;

// Every text is compared as its UTF-8 bytes, one character for each: what the encodings below decode to.

function utf8(text: string): string {
  return Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join('');
}

/**
 * The white space of `\s`, each character as its whole UTF-8 sequence: a single byte of one also stands inside other
 * characters. The last alternative is a no-break space of one byte, as Latin-1 has it: no UTF-8 puts it after ASCII.
 */
const WHITE_SPACE =
  /[\t-\r ]|\xc2\xa0|\xe1\x9a\x80|\xe2\x80[\x80-\x8a\xa8\xa9\xaf]|\xe2\x81\x9f|\xe3\x80\x80|\xef\xbb\xbf|(?<=[^\x80-\xff])\xa0+/g;

/** Leave out what does not tell two copies apart: PEM armor, white space and escaped line breaks. */
function bare(bytes: string): string {
  return bytes
    .replace(/-----[^-]*-----/g, '')
    .replace(/\\+[nrt]/g, '')
    .replace(WHITE_SPACE, '');
}

/** The bytes with the runs of an encoding whole again: without white space, line breaks and escaped slashes. */
function joined(bytes: string): string {
  return bytes.replace(/\\+[nr]|\\(?=\/)/g, '').replace(WHITE_SPACE, '');
}

function fromHex(digits: string): string {
  return String.fromCharCode(Number.parseInt(digits, 16));
}

/** The bytes with their escapes read: `\u00e9` of a character, `%c3` and `\xc3` of a byte. */
function unescaped(text: string): string {
  const characters = text.replace(/\\+u([0-9a-f]{4})/gi, (_, digits: string) => fromHex(digits));
  return utf8(characters).replace(/(?:%|\\+x)([0-9a-f]{2})/gi, (_, digits: string) => fromHex(digits));
}

/** Every reading of the Base64 runs that can hold `size` bytes, also of a run cut out of a longer one. */
function base64Decoded(bytes: string, size: number): string[] {
  const runs = joined(bytes).match(/[\w+/-]+/g) ?? [];
  return runs
    .filter((run) => run.length * 6 >= size * 8)
    .flatMap((run) => {
      const standard = run.replaceAll('-', '+').replaceAll('_', '/');
      return [0, 1, 2, 3].map((start) => {
        const cut = standard.slice(start);
        // One character past the last whole group holds no byte, and cannot be decoded.
        return atob(cut.length % 4 === 1 ? cut.slice(0, -1) : cut);
      });
    });
}

/** Both readings of the hexadecimal runs that can hold `size` bytes: a digit may stand before the first pair. */
function hexDecoded(bytes: string, size: number): string[] {
  const runs = joined(bytes).match(/[0-9a-f]+/gi) ?? [];
  return runs
    .filter((run) => run.length >= size * 2)
    .flatMap((run) =>
      [run, run.slice(1)].map((cut) => cut.replace(/(..)|.$/g, (_, pair?: string) => (pair ? fromHex(pair) : ''))),
    );
}

/** Whether `text` repeats `secret` or a recognisable part of it, as written, escaped or encoded. */
export function echoesSecret(text: string, secret: string): boolean {
  const kept = bare(utf8(secret)) || utf8(secret.trim());
  if (kept === '') return false;
  const size = Math.min(WINDOW, kept.length);
  const windows = new Set(Array.from({ length: kept.length - size + 1 }, (_, at) => kept.slice(at, at + size)));

  const holds = (reading: string) => {
    const candidate = bare(reading);
    for (let at = 0; at + size <= candidate.length; at += 1) {
      if (windows.has(candidate.slice(at, at + size))) return true;
    }
    return false;
  };
  const plain = [utf8(text), unescaped(text)];
  return [
    ...plain,
    ...plain.flatMap((reading) => [...base64Decoded(reading, size), ...hexDecoded(reading, size)]),
  ].some(holds);
}
