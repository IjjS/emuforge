import type { KeyMetadata } from '@aws-sdk/client-kms';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';

import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import { returnedAlgorithms } from '../api';

const fixed = (label: string, value: string | undefined): KeyValuePairsProps.Item[] =>
  value === undefined ? [] : [{ label, value: <ValueText kind="fixed" value={value} /> }];

/** What DescribeKey returned of the key's algorithms, Regions and material. A value it left out is not shown. */
export function KeyConfiguration({ metadata }: { metadata: KeyMetadata }) {
  const { MultiRegion, MultiRegionConfiguration, CurrentKeyMaterialId, ExpirationModel, ValidTo } = metadata;
  const items: KeyValuePairsProps.Item[] = [
    ...returnedAlgorithms(metadata).map(({ label, algorithms }) => ({
      label,
      value: algorithms.map((algorithm) => (
        <div key={algorithm}>
          <ValueText kind="fixed" value={algorithm} />
        </div>
      )),
    })),
    ...fixed('Region mode', MultiRegion === undefined ? undefined : MultiRegion ? 'Multi-Region' : 'Single-Region'),
    ...fixed('Multi-Region role', MultiRegionConfiguration?.MultiRegionKeyType),
    ...(CurrentKeyMaterialId === undefined
      ? []
      : [
          {
            label: 'Current key material ID',
            value: <CopyValue label="Current key material ID" kind="name" value={CurrentKeyMaterialId} />,
          },
        ]),
    ...fixed('Material expiration', ExpirationModel),
    ...(ValidTo === undefined ? [] : [{ label: 'Material valid to', value: creationDateText(ValidTo) }]),
  ];
  if (items.length === 0) return null;

  return (
    <Container header={<Header variant="h2">Key configuration</Header>}>
      <KeyValuePairs ariaLabel="Key configuration" columns={3} minColumnWidth={220} items={items} />
    </Container>
  );
}
