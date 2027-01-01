import type { KeyMetadata } from '@aws-sdk/client-kms';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { CopyValue } from '../../../../components/copy-value';
import { ValueText } from '../../../../components/value-text';
import { primaryOf } from '../../import-api';
import { relatedKeys } from '../../replica-api';

interface Wrapping {
  /** The key specs that take the material. */
  specs: RegExp;
  material: string;
  algorithms: readonly string[];
}

const SYMMETRIC: Wrapping = {
  specs: /^SYMMETRIC_DEFAULT$/,
  material: 'Symmetric key, 32 bytes',
  algorithms: ['RSAES_OAEP_SHA_256', 'RSAES_OAEP_SHA_1', 'RSA_AES_KEY_WRAP_SHA_256', 'RSA_AES_KEY_WRAP_SHA_1'],
};

/** The wrapping algorithms the emulator was seen to import each kind of material with (issue 637, R6), and no other. */
const WRAPPINGS: readonly Wrapping[] = [
  SYMMETRIC,
  {
    specs: /^HMAC_/,
    material: 'HMAC key, 28, 32, 48 or 64 bytes to match its spec',
    algorithms: ['RSAES_OAEP_SHA_256'],
  },
  { specs: /^RSA_/, material: 'RSA private key, PKCS #8 DER', algorithms: ['RSA_AES_KEY_WRAP_SHA_256'] },
  {
    specs: /^(?:ECC_|SM2$)/,
    material: 'ECC or SM2 private key, PKCS #8 DER',
    algorithms: ['RSA_AES_KEY_WRAP_SHA_256', 'RSAES_OAEP_SHA_256'],
  },
];

const ALGORITHMS_TITLE = 'Wrapping algorithms that import';

function Algorithms({ wrappings }: { wrappings: readonly Wrapping[] }) {
  return (
    <KeyValuePairs
      ariaLabel="Wrapping algorithms by material"
      columns={wrappings.length > 1 ? 2 : 1}
      minColumnWidth={260}
      items={wrappings.map(({ material, algorithms }) => ({
        label: material,
        value: algorithms.map((algorithm) => (
          <div key={algorithm}>
            <ValueText kind="fixed" value={algorithm} />
          </div>
        )),
      }))}
    />
  );
}

function SymmetricRefusal() {
  return (
    <>
      For symmetric material the emulator answers 501 to <ValueText kind="fixed" value="RSAES_PKCS1_V1_5" /> and{' '}
      <ValueText kind="fixed" value="SM2PKE" />.
    </>
  );
}

/**
 * How to prepare a package outside Studio for the key `keyId` in `region`. With a `keySpec` whose material is known,
 * the algorithms are that material's alone and stay folded, so the fields follow; without one, every material's show.
 */
export function ImportGuidance({
  keyId,
  region,
  keySpec,
}: {
  keyId: string;
  region: string;
  keySpec?: string | undefined;
}) {
  const known = keySpec === undefined ? undefined : WRAPPINGS.find(({ specs }) => specs.test(keySpec));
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
      {known !== undefined ? (
        <ExpandableSection headerText={ALGORITHMS_TITLE} headingTagOverride="h3">
          <SpaceBetween size="xs">
            <Algorithms wrappings={[known]} />
            {known === SYMMETRIC && (
              <Box variant="p">
                <SymmetricRefusal />
              </Box>
            )}
          </SpaceBetween>
        </ExpandableSection>
      ) : (
        <SpaceBetween size="m">
          <SpaceBetween size="xs">
            <Box variant="h4" tagOverride="h3">
              {ALGORITHMS_TITLE}
            </Box>
            <Algorithms wrappings={WRAPPINGS} />
          </SpaceBetween>
          <Box variant="p">
            <SymmetricRefusal /> After a 501 the same import choices stay unavailable, for other files too, until you
            leave this key page and open it again.
          </Box>
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}

/** What a 501 leaves behind, to show beside it: other files do not make the same choices available again. */
export function ImportHold() {
  return (
    <Box variant="p">
      These import choices stay unavailable, for other files too, until you leave this key page and open it again.
    </Box>
  );
}

/** Which material a replica that waits for its import takes, with the Regions DescribeKey returned and no other. */
export function PrimaryMaterialNote({ metadata }: { metadata: KeyMetadata }) {
  const primary = primaryOf(metadata)?.region;
  const replica = relatedKeys(metadata).find(({ arn }) => arn === metadata.Arn)?.region;
  return (
    <Alert type="info">
      Use the same key material as the primary
      {primary !== undefined && (
        <>
          {' '}
          in <ValueText kind="fixed" value={primary} />
        </>
      )}
      , wrapped for {replica === undefined ? 'this replica' : <ValueText kind="fixed" value={replica} />}. Other
      material is refused.
    </Alert>
  );
}
