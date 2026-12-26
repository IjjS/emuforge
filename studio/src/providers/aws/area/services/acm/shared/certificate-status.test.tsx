import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';

import { CertificateStatus } from './certificate-status';

it.each([
  ['ISSUED', 'success'],
  ['SUCCESS', 'success'],
  ['PENDING_VALIDATION', 'pending'],
  ['FAILED', 'error'],
  ['VALIDATION_TIMED_OUT', 'error'],
  ['REVOKED', 'error'],
  ['EXPIRED', 'error'],
  ['INACTIVE', 'stopped'],
  ['SOMETHING_NEW', 'info'],
])('shows %s as returned with the %s indicator', (status, type) => {
  const { container } = render(<CertificateStatus status={status} />);
  const indicator = createWrapper(container).findStatusIndicator()?.getElement();
  expect(indicator).toHaveTextContent(new RegExp(`^${status}$`));
  expect(indicator?.className).toMatch(new RegExp(`status-${type}`));
});

it('claims no status when none was returned', () => {
  const { container } = render(<CertificateStatus status={undefined} />);
  expect(container).toHaveTextContent(/^-$/);
  expect(createWrapper(container).findStatusIndicator()).toBeNull();
});
