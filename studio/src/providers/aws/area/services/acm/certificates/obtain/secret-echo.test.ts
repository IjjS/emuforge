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

it('finds a part of a long multibyte secret in either encoding', () => {
  const secret = '합성된 시험용 비밀 값';
  expect(echoesSecret(`near ${hex(secret).slice(7, 45)}`, secret)).toBe(true);
  expect(echoesSecret(`near ${base64(secret).slice(5, 29)}`, secret)).toBe(true);
});

it('finds nothing of a blank secret', () => {
  expect(echoesSecret('any text', ' \n')).toBe(false);
});
