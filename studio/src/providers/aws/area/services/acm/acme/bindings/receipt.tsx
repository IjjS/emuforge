import Link from '@cloudscape-design/components/link';

import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import { acmeBindingPath } from '../../paths';

/** The result of a creation, with the way to the external account binding of the returned ARN. */
export function CreatedReceipt({ arn }: { arn: string }) {
  const follow = useFollow();
  return (
    <>
      ACME external account binding{' '}
      <Link color="inverted" href={acmeBindingPath(arn)} onFollow={follow}>
        <ValueText kind="address" value={arn} />
      </Link>{' '}
      created.
    </>
  );
}
