import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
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

const ALL_FAMILIES = ['Symmetric key', 'HMAC key', 'RSA private key', 'ECC or SM2 private key'];

it.each([
  { keySpec: 'SYMMETRIC_DEFAULT', family: 'Symmetric key', algorithms: 4 },
  { keySpec: 'HMAC_224', family: 'HMAC key', algorithms: 1 },
  { keySpec: 'HMAC_512', family: 'HMAC key', algorithms: 1 },
  { keySpec: 'RSA_4096', family: 'RSA private key', algorithms: 1 },
  { keySpec: 'ECC_NIST_P256', family: 'ECC or SM2 private key', algorithms: 2 },
  { keySpec: 'ECC_SECG_P256K1', family: 'ECC or SM2 private key', algorithms: 2 },
  { keySpec: 'SM2', family: 'ECC or SM2 private key', algorithms: 2 },
])('folds away the algorithms of $keySpec alone, open to a press', ({ keySpec, family, algorithms }) => {
  const { container } = render(<ImportGuidance keyId={KEY} region={REGION} keySpec={keySpec} />);
  expect(screen.getByRole('button', { name: 'Copy Key ID' })).toBeVisible();
  const title = screen.getByRole('button', { name: 'Wrapping algorithms that import' });
  expect(title).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(title);
  expect(title).toHaveAttribute('aria-expanded', 'true');
  const section = createWrapper(container).findExpandableSection()?.findContent().getElement();
  expect(ALL_FAMILIES.filter((each) => section?.textContent?.includes(each))).toEqual([family]);
  const symmetric = keySpec === 'SYMMETRIC_DEFAULT';
  // The refused algorithms are named on a symmetric key only.
  expect(section?.querySelectorAll('.aws-area-value')).toHaveLength(algorithms + (symmetric ? 2 : 0));
  expect(container.textContent?.includes('answers 501')).toBe(symmetric);
  expect(container).not.toHaveTextContent('stay unavailable');
});

it('shows the algorithms of every material for a spec it does not know', () => {
  const { container } = render(<ImportGuidance keyId={KEY} region={REGION} keySpec="NEW_SPEC" />);
  expect(ALL_FAMILIES.filter((each) => container.textContent?.includes(each))).toEqual(ALL_FAMILIES);
});
