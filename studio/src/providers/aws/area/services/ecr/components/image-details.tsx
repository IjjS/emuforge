import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import type { ImageRow } from '../image-api';
import { imageSizeText, imageStatusText, imageTagsText } from '../image-format';

export function ImageDetails({ image }: { image: ImageRow }) {
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={3}
        items={[
          { label: 'Digest', value: <CopyValue label="Digest" value={image.imageDigest} kind="name" none="-" /> },
          {
            label: 'Tags',
            value: (
              <SpaceBetween size="xxxs">
                {imageTagsText(image.imageTags).map((tag) => (
                  <ValueText key={tag} kind="name" value={tag} />
                ))}
              </SpaceBetween>
            ),
          },
          { label: 'Pushed', value: creationDateText(image.imagePushedAt) },
          { label: 'Size', value: imageSizeText(image.imageSizeInBytes) },
          {
            label: 'Manifest media type',
            value: <ValueText kind="name" value={image.imageManifestMediaType} none="-" />,
          },
          {
            label: 'Artifact media type',
            value: <ValueText kind="name" value={image.artifactMediaType} none="-" />,
          },
          {
            label: 'Status',
            value: <ValueText kind="fixed" value={imageStatusText(image.imageStatus.value)} />,
          },
          ...(image.lastArchivedAt === undefined
            ? []
            : [{ label: 'Archived at', value: creationDateText(image.lastArchivedAt) }]),
          ...(image.lastActivatedAt === undefined
            ? []
            : [{ label: 'Restored at', value: creationDateText(image.lastActivatedAt) }]),
        ]}
      />
    </Container>
  );
}
