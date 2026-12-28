import Box from '@cloudscape-design/components/box';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { CopyValue } from '../../../../components/copy-value';
import { ValueText } from '../../../../components/value-text';

/** The wrapping algorithms the emulator was seen to import each kind of material with (issue 637, R6), and no other. */
const WRAPPINGS = [
  {
    material: 'Symmetric key, 32 bytes',
    algorithms: ['RSAES_OAEP_SHA_256', 'RSAES_OAEP_SHA_1', 'RSA_AES_KEY_WRAP_SHA_256', 'RSA_AES_KEY_WRAP_SHA_1'],
  },
  { material: 'HMAC key, 28, 32, 48 or 64 bytes to match its spec', algorithms: ['RSAES_OAEP_SHA_256'] },
  { material: 'RSA private key, PKCS #8 DER', algorithms: ['RSA_AES_KEY_WRAP_SHA_256'] },
  {
    material: 'ECC or SM2 private key, PKCS #8 DER',
    algorithms: ['RSA_AES_KEY_WRAP_SHA_256', 'RSAES_OAEP_SHA_256'],
  },
] as const;

/** How to prepare a package outside Studio for the key `keyId` in `region`, with what the emulator takes. */
export function ImportGuidance({ keyId, region }: { keyId: string; region: string }) {
  return (
    <SpaceBetween size="m">
      <Box variant="p">
        Prepare the import token and wrapped key material outside Studio using GetParametersForImport for this key in{' '}
        <ValueText kind="fixed" value={region} />. Select both binary files. Never select an unwrapped key.
      </Box>
      <KeyValuePairs
        ariaLabel="Key to prepare for"
        items={[{ label: 'Key ID', value: <CopyValue label="Key ID" kind="name" value={keyId} /> }]}
      />
      <SpaceBetween size="xs">
        <Box variant="h4" tagOverride="h3">
          Wrapping algorithms that import
        </Box>
        <KeyValuePairs
          ariaLabel="Wrapping algorithms by material"
          columns={2}
          minColumnWidth={260}
          items={WRAPPINGS.map(({ material, algorithms }) => ({
            label: material,
            value: algorithms.map((algorithm) => (
              <div key={algorithm}>
                <ValueText kind="fixed" value={algorithm} />
              </div>
            )),
          }))}
        />
      </SpaceBetween>
      <Box variant="p">
        For symmetric material the emulator answers 501 to <ValueText kind="fixed" value="RSAES_PKCS1_V1_5" /> and{' '}
        <ValueText kind="fixed" value="SM2PKE" />. After a 501 the same import choices stay unavailable, for other files
        too, until you leave this key page and open it again.
      </Box>
    </SpaceBetween>
  );
}
