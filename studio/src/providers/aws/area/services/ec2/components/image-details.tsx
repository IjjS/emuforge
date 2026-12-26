import Box from '@cloudscape-design/components/box';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';

import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { instanceHref, NONE } from '../format';
import type { CatalogueImage } from '../image-api';

/** What a row of the image list holds back until it is asked for. */
export function ImageDetails({ image }: { image: CatalogueImage }) {
  const handleFollow = useFollow();
  const { id, description, rootDeviceName, sourceInstanceId, snapshotIds, tags } = image;
  return (
    <ExpandableSection variant="inline" headerText="Details" headerAriaLabel={`Details of ${id}`}>
      {/* Room for the values once open; closed, they take none from the columns after them. */}
      <Box nativeAttributes={{ style: { minWidth: '26ch' } }}>
        <KeyValuePairs
          ariaLabel={`Details of ${id}`}
          columns={1}
          items={[
            { label: 'Description', value: <ValueText kind="text" value={description} none={NONE} /> },
            { label: 'Root device name', value: <ValueText kind="address" value={rootDeviceName} none={NONE} /> },
            {
              label: 'Source instance',
              value:
                sourceInstanceId === undefined ? (
                  NONE
                ) : (
                  <Link href={instanceHref(sourceInstanceId)} onFollow={handleFollow}>
                    <ValueText kind="name" value={sourceInstanceId} />
                  </Link>
                ),
            },
            {
              label: 'Backing snapshots',
              value:
                snapshotIds.length === 0
                  ? NONE
                  : snapshotIds.map((snapshotId, index) => (
                      <div key={index}>
                        <ValueText kind="name" value={snapshotId} />
                      </div>
                    )),
            },
            {
              label: 'Tags',
              value:
                tags.length === 0
                  ? NONE
                  : tags.map(({ key, value }) => (
                      <Box key={key}>
                        <ValueText kind="text" value={value === '' ? key : `${key} = ${value}`} />
                      </Box>
                    )),
            },
          ]}
        />
      </Box>
    </ExpandableSection>
  );
}
