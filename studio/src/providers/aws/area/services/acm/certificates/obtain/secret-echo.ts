/** A run of the secret this long, in any of the encodings below, counts as giving it back. */
const WINDOW = 12;

/** Leave out what does not tell two copies apart: PEM armor, white space and escaped line breaks. */
function bare(text: string): string {
  return text.replace(/-----[^-]*-----/g, '').replace(/\\+[nrt]|\s+/g, '');
}

function percentDecoded(text: string): string {
  return text.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** Every reading of the text's Base64 runs, also of a run cut out of a longer one. */
function base64Decoded(text: string): string[] {
  const runs = text.replace(/\\+[nr]|\\(?=\/)|\s+/g, '').match(/[\w+/-]{8,}/g) ?? [];
  return runs.flatMap((run) => {
    const standard = run.replaceAll('-', '+').replaceAll('_', '/');
    return [0, 1, 2, 3].map((start) => {
      const cut = standard.slice(start);
      return atob(cut.slice(0, cut.length - (cut.length % 4)));
    });
  });
}

function hexDecoded(text: string): string[] {
  const runs = text.match(/(?:[0-9a-f]{2}){8,}/gi) ?? [];
  return runs.map((run) => percentDecoded(run.replace(/../g, '%$&')));
}

/** Whether `text` repeats `secret` or a recognisable part of it, as written, escaped or encoded. */
export function echoesSecret(text: string, secret: string): boolean {
  const kept = bare(secret) || secret.trim();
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
  const plain = [text, percentDecoded(text)];
  return [...plain, ...plain.flatMap((reading) => [...base64Decoded(reading), ...hexDecoded(reading)])].some(holds);
}
