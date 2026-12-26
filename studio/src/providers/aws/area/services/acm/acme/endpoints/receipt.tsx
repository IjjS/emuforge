import './receipt.css';

import Link from '@cloudscape-design/components/link';

import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import { acmeEndpointPath } from '../../paths';

/** The result of a creation, with the way to the endpoint of the returned ARN. */
export function CreatedReceipt({ arn }: { arn: string }) {
  const follow = useFollow();
  return (
    <>
      ACME endpoint{' '}
      <Link color="inverted" href={acmeEndpointPath(arn)} onFollow={follow}>
        <span className="acm-acme-endpoint-receipt">
          <ValueText kind="address" value={arn} />
        </span>
      </Link>{' '}
      created.
    </>
  );
}
