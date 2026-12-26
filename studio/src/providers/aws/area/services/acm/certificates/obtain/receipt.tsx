import Link from '@cloudscape-design/components/link';

import { NameText } from '../../../../components/name-text';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import { certificateId, certificatePath } from '../../paths';

/** A result shown on the list, with the way to the certificate of the returned ARN. */
export function Receipt({ result, arn, showArn = false }: { result: string; arn: string; showArn?: boolean }) {
  const follow = useFollow();
  return (
    <>
      <span>{result}</span>{' '}
      <Link color="inverted" href={certificatePath(arn)} onFollow={follow}>
        {/* The ID's own box paints no underline, so these words show the link; its name stays the ID. */}
        <span aria-hidden="true">View certificate </span>
        <NameText name={certificateId(arn)} />
      </Link>
      {showArn && (
        <div>
          ARN: <ValueText kind="address" value={arn} />
        </div>
      )}
    </>
  );
}
