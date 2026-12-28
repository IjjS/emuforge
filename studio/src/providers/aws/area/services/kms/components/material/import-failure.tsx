import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { actionFailureItem } from '../../../../components/failure-states';
import { useFollow } from '../../../../components/use-follow';
import { IMPORT_ACCESS_DENIED, IMPORT_FAILED, IMPORT_KEY_MATERIAL, IMPORT_NOT_IMPLEMENTED } from '../../import-api';

const SELECT_AGAIN = 'Select both files again to retry.';

/** Why an import was refused, in fixed words: nothing of the answer is repeated. */
export function ImportFailure({ failure, endpoint }: { failure: RequestFailure; endpoint: string | undefined }) {
  const alert = useRef<AlertProps.Ref>(null);
  const handleFollow = useFollow();
  useEffect(() => {
    alert.current?.focus();
  }, [failure]);

  if (failure.kind === 'not-implemented') return <Alert ref={alert} type="info" header={IMPORT_NOT_IMPLEMENTED} />;
  if (failure.kind === 'access-denied' || failure.kind === 'other') {
    return (
      <div role="alert">
        <Alert ref={alert} type="error" header={failure.kind === 'other' ? IMPORT_FAILED : IMPORT_ACCESS_DENIED}>
          {SELECT_AGAIN}
        </Alert>
      </div>
    );
  }
  return (
    <div role="alert">
      <Alert ref={alert} type="error" header={actionFailureItem(failure, IMPORT_KEY_MATERIAL, endpoint).header}>
        <SpaceBetween size="xxs">
          <div>
            The import may have reached the key before the connection was lost. Check the key status and its material
            before you import again. {SELECT_AGAIN}
          </div>
          <Link href="/" onFollow={handleFollow}>
            Connection status
          </Link>
        </SpaceBetween>
      </Alert>
    </div>
  );
}
