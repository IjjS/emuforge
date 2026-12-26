import Link from '@cloudscape-design/components/link';

import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import { acmeBindingPath } from '../../paths';

/**
 * The result of a creation, with the way to the external account binding of the returned ARN. The breaking boxes of the
 * ARN show no underline, so a link in plain words after it is the one seen as a link.
 */
export function CreatedReceipt({ arn }: { arn: string }) {
  const follow = useFollow();
  const path = acmeBindingPath(arn);
  return (
    <>
      ACME external account binding{' '}
      <Link color="inverted" href={path} onFollow={follow}>
        <ValueText kind="address" value={arn} />
      </Link>{' '}
      created.{' '}
      <Link color="inverted" href={path} onFollow={follow}>
        View external account binding
      </Link>
    </>
  );
}
