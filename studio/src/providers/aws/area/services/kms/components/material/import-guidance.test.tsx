import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { ImportGuidance } from './import-guidance';

const KEY = 'mrk-1234abcd12ab34cd56ef1234567890ab';
const REGION = 'ap-northeast-1';

function show() {
  return render(<ImportGuidance keyId={KEY} region={REGION} />).container;
}

it('says how to prepare the files for the key in its Region, which never breaks', () => {
  const guidance = show();
  expect(guidance).toHaveTextContent(
    `Prepare the import token and wrapped key material outside Studio using GetParametersForImport for this key in ${REGION}. Select both binary files. Never select an unwrapped key.`,
  );
  expect(screen.getByText(REGION)).toHaveClass('aws-area-value-whole');
});

it('gives the key ID with its copy control', () => {
  const copy = createWrapper(show()).findCopyToClipboard();
  expect(copy?.findTextToCopy()?.getElement()).toHaveTextContent(KEY);
  expect(screen.getByRole('button', { name: 'Copy Key ID' })).toBeVisible();
});

it('names the wrapping algorithms by material and what a 501 holds', () => {
  const guidance = show();
  const wrappings = createWrapper(guidance)
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .slice(1)
    .map((item) => [
      item.findLabel()?.getElement().textContent,
      [...(item.findValue()?.getElement().querySelectorAll('.aws-area-value') ?? [])].map((each) => each.textContent),
    ]);
  expect(wrappings).toEqual([
    [
      'Symmetric key, 32 bytes',
      ['RSAES_OAEP_SHA_256', 'RSAES_OAEP_SHA_1', 'RSA_AES_KEY_WRAP_SHA_256', 'RSA_AES_KEY_WRAP_SHA_1'],
    ],
    ['HMAC key, 28, 32, 48 or 64 bytes to match its spec', ['RSAES_OAEP_SHA_256']],
    ['RSA private key, PKCS #8 DER', ['RSA_AES_KEY_WRAP_SHA_256']],
    ['ECC or SM2 private key, PKCS #8 DER', ['RSA_AES_KEY_WRAP_SHA_256', 'RSAES_OAEP_SHA_256']],
  ]);
  expect(guidance).toHaveTextContent('For symmetric material the emulator answers 501 to RSAES_PKCS1_V1_5 and SM2PKE.');
  expect(guidance).toHaveTextContent('until you leave this key page and open it again.');
});
