import type { CertificateDetail } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { AcmReadFailure } from '../../shared/read-failure';
import { useCertificate } from '../detail/queries';
import { whyUnavailable, type CertificateAction } from './eligibility';

/**
 * The certificate as it is when an action's dialog opens. Until it is read, and when the action does not apply to
 * it, `notice` says so in place of the dialog's fields.
 */
export function useOpenCertificate(
  connection: AreaConnection,
  arn: string,
  action: CertificateAction,
): { certificate: CertificateDetail; notice?: never } | { certificate?: never; notice: ReactNode } {
  const read = useCertificate(connection.engineOrigin, arn);
  if (read.failure !== undefined) {
    return {
      notice: (
        <AcmReadFailure failure={read.failure} connection={connection} resource="certificate" onRetry={read.refresh} />
      ),
    };
  }
  if (read.value === undefined) {
    return { notice: <StatusIndicator type="loading">Loading certificate…</StatusIndicator> };
  }
  if (!read.value.found) return { notice: <Box>The local emulator could not find this certificate.</Box> };

  const reason = whyUnavailable(action, read.value.certificate);
  return reason === undefined ? { certificate: read.value.certificate } : { notice: <Box>{reason}</Box> };
}
