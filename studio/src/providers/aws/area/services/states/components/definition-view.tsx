import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';

import { ValueText } from '../../../components/value-text';
import { readingText } from '../json-text';

// A state machine's definition on S3 (issue 86, requirement S3, "The definition"): the emulator's text parsed as
// JSON and indented by two spaces for reading, or as stored when it does not parse; its copy control copies the text
// exactly as the emulator stores it.

/** The description of the reading view. */
export const READING_DESCRIPTION = 'Indented for reading. Copy gives the text as the emulator stores it.';

export function DefinitionView({ definition }: { definition: string }) {
  const { shown, copied } = readingText(definition);
  return (
    <Container
      header={
        <Header
          variant="h2"
          description={READING_DESCRIPTION}
          actions={
            <CopyToClipboard
              variant="button"
              textToCopy={copied}
              copyButtonText="Copy definition"
              copySuccessText="Definition copied"
              copyErrorText="Definition could not be copied"
              popoverRenderWithPortal={false}
            />
          }
        >
          Definition
        </Header>
      }
    >
      <Box variant="code" display="block">
        {/* The indents and line breaks kept; inside, free text of the area's one way of breaking. */}
        <span style={{ whiteSpace: 'pre-wrap' }}>
          <ValueText kind="text" value={shown} />
        </span>
      </Box>
    </Container>
  );
}
