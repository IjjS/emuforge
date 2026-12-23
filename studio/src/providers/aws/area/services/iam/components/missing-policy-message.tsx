import Box from '@cloudscape-design/components/box';

import { ValueText } from '../../../components/value-text';

export function MissingPolicyMessage({ arn }: { arn: string | undefined }) {
  return (
    <Box variant="p" color="inherit">
      {arn === undefined ? (
        'The emulator holds no policy with this ARN.'
      ) : (
        <>
          The emulator holds no policy with ARN <ValueText kind="address" value={arn} />.
        </>
      )}
    </Box>
  );
}
