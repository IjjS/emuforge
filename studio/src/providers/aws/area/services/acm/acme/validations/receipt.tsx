import Link from '@cloudscape-design/components/link';

import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import { acmeValidationPath } from '../../paths';

/**
 * The result of a creation, with the way to the domain validation of the returned ARN. A link's underline does not show
 * under the ARN's own boxes, so a link of plain words follows it.
 */
export function CreatedReceipt({ arn }: { arn: string }) {
  const follow = useFollow();
  return (
    <>
      ACME domain validation{' '}
      <Link color="inverted" href={acmeValidationPath(arn)} onFollow={follow}>
        <ValueText kind="address" value={arn} />
      </Link>{' '}
      created.{' '}
      <Link color="inverted" href={acmeValidationPath(arn)} onFollow={follow}>
        View domain validation
      </Link>
    </>
  );
}
