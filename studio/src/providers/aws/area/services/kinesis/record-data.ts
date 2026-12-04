export const RECORD_PREVIEW_LENGTH = 256;

export function recordData(bytes: Uint8Array) {
  let kind: 'text' | 'base64' = 'text';
  let value: string;
  try {
    value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    kind = 'base64';
    const chunks: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += 0x6000) {
      // Each chunk except the last contains whole Base64 groups and needs no padding.
      chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 0x6000))));
    }
    value = chunks.join('');
  }

  let length = 0;
  let previewEnd = 0;
  for (const character of value) {
    length += 1;
    if (length <= RECORD_PREVIEW_LENGTH) previewEnd += character.length;
  }
  return { kind, value, preview: value.slice(0, previewEnd), length, size: bytes.byteLength };
}
