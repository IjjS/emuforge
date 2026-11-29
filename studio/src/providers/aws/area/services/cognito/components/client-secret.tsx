import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { CopyValue } from '../../../components/copy-value';

// A client's secret (issue 134, requirement S10): "None" when the client has no secret; otherwise hidden until "Show",
// then the value as text with its copy control and "Hide". Its state is its own, so leaving the page and coming back
// hides it again. The value is passed to nothing but what draws it after "Show".

export function ClientSecret({ secret }: { secret: string | undefined }) {
  const [shown, setShown] = useState(false);
  if (secret === undefined || secret === '') return <>None</>;
  if (!shown) {
    return (
      <SpaceBetween size="xs" direction="horizontal" alignItems="center">
        <Box>Hidden</Box>
        <Button variant="inline-link" onClick={() => setShown(true)}>
          Show
        </Button>
      </SpaceBetween>
    );
  }
  return (
    <SpaceBetween size="xs" direction="horizontal" alignItems="center">
      <CopyValue label="client secret" kind="name" value={secret} />
      <Button variant="inline-link" onClick={() => setShown(false)}>
        Hide
      </Button>
    </SpaceBetween>
  );
}
