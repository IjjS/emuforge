import { describe, expect, it } from 'vitest';

import { echoesSecret } from './secret-echo';

const bytesOf = (text: string) => Array.from(new TextEncoder().encode(text));
const hex = (text: string, before = '') =>
  bytesOf(text)
    .map((byte) => `${before}${byte.toString(16).padStart(2, '0')}`)
    .join('');
const base64 = (text: string) => btoa(String.fromCharCode(...bytesOf(text)));
const escaped = (text: string) =>
  Array.from({ length: text.length }, (_, at) => `\\u${text.charCodeAt(at).toString(16).padStart(4, '0')}`).join('');

// Synthetic values: two characters of five bytes, one outside the basic plane, and one longer than a window.
describe.each(['키é', '🔑', 'pä55', 'synthetic 합성 값 – nur für Tests'])('of the secret %s', (secret) => {
  it.each([
    ['as written', secret],
    ['in hexadecimal', hex(secret)],
    ['in upper case hexadecimal', hex(secret).toUpperCase()],
    ['in hexadecimal after an odd digit', `0${hex(secret)}`],
    ['percent-encoded', hex(secret, '%')],
    ['in byte escapes', `b'${hex(secret, '\\x')}'`],
    ['in character escapes', escaped(secret)],
    ['in Base64', base64(secret)],
    ['in unpadded Base64', base64(secret).replace(/=+$/, '')],
    ['in URL-safe Base64', base64(secret).replaceAll('+', '-').replaceAll('/', '_')],
    ['in percent-encoded Base64', encodeURIComponent(base64(secret))],
    ['inside a longer Base64 value', base64(`a=${secret}&b`)],
  ])('finds an echo %s', (_, echo) => {
    expect(echoesSecret(echo, secret)).toBe(true);
    expect(echoesSecret(`Bad value (${echo}).`, secret)).toBe(true);
  });

  it.each([
    '',
    'ValidationException',
    'The private key does not match the certificate.',
    hex('다른 값'),
    base64('다른 값'),
  ])('leaves %j alone', (text) => {
    expect(echoesSecret(text, secret)).toBe(false);
  });
});

// Every other character of white space than the ASCII ones, between fragments shorter than a window.
describe.each(Array.from('\u00a0\u1680\u2003\u2028\u2029\u202f\u205f\u3000\ufeff', (space) => [escaped(space), space]))(
  'with %s between the fragments',
  (_, space) => {
    const spaced = (text: string) => (text.match(/.{1,4}/gsu) ?? []).join(space);

    it.each(['synthetic-key-material', 'synthetic voilà 렠 합성 값'])('finds an echo of %s', (secret) => {
      for (const echo of [
        spaced(secret),
        escaped(spaced(secret)),
        encodeURIComponent(spaced(secret)),
        hex(spaced(secret)),
        base64(spaced(secret)),
        spaced(hex(secret)),
        spaced(base64(secret)),
        encodeURIComponent(spaced(base64(secret))),
      ]) {
        expect(echoesSecret(`Bad value (${echo}).`, secret), echo).toBe(true);
        expect(echoesSecret(`Bad value (${echo}).`, 'another-secret-value')).toBe(false);
      }
      expect(echoesSecret(`Bad value (${secret}).`, spaced(secret))).toBe(true);
    });
  },
);

it('finds an echo with a no-break space of one byte, as Latin-1 encodes it', () => {
  const [secret, spaced] = ['synthetic-key-material', 'synthet\u00a0ic-key-\u00a0\u00a0material'];
  expect(echoesSecret(btoa(spaced), secret)).toBe(true);
  expect(echoesSecret(spaced.replaceAll('\u00a0', '%A0'), secret)).toBe(true);
});

it.each(['voilà', '렠렠', '。〠'])('keeps the bytes of %s that white space also has', (secret) => {
  expect(echoesSecret(hex(secret), secret)).toBe(true);
  expect(echoesSecret(base64(secret), secret)).toBe(true);
  expect(echoesSecret(secret.slice(0, -1), secret)).toBe(false);
});

it('finds a part of a long multibyte secret in either encoding', () => {
  const secret = '합성된 시험용 비밀 값';
  expect(echoesSecret(`near ${hex(secret).slice(7, 45)}`, secret)).toBe(true);
  expect(echoesSecret(`near ${base64(secret).slice(5, 29)}`, secret)).toBe(true);
});

it('finds nothing of a blank secret', () => {
  expect(echoesSecret('any text', ' \n')).toBe(false);
});
