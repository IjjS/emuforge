import Box from '@cloudscape-design/components/box';
import { Fragment } from 'react';

import { ValueText } from '../../../../components/value-text';

/** What stands between the parts of a choice's description (`described` of the choice sources). */
const BETWEEN = ' · ';

const isAddress = (text: string) => /^\S*[:/]\S*$/.test(text);

/** The choice of a closed field, on as many lines as it needs. */
export function Chosen({ label, description }: { label: string; description: string | undefined }) {
  return (
    <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
      <ValueText kind={isAddress(label) ? 'address' : 'name'} value={label} />
      {description !== undefined && (
        <Box variant="span" display="block" fontSize="body-s" color="text-body-secondary">
          {description.split(BETWEEN).map((part, index) => (
            <Fragment key={index}>
              {index > 0 && BETWEEN}
              <ValueText kind={isAddress(part) ? 'address' : 'text'} value={part} />
            </Fragment>
          ))}
        </Box>
      )}
    </Box>
  );
}
