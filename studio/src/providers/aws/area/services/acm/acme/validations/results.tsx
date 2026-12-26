import { ValueText } from '../../../../components/value-text';
import { ACME_VALIDATIONS_PATH } from '../../paths';
import { VALIDATION_OPERATIONS } from './api';
import { CreatedReceipt } from './receipt';
import type { ScopedKind } from './scoped-results';

/** What the list of domain validations says after a creation or a deletion. */
export const VALIDATION_RESULTS: ScopedKind = {
  listPath: ACME_VALIDATIONS_PATH,
  receipts: {
    [VALIDATION_OPERATIONS.create]: (arn) => <CreatedReceipt arn={arn} />,
    [VALIDATION_OPERATIONS.delete]: (arn) => (
      <>
        ACME domain validation <ValueText kind="address" value={arn} /> deleted.
      </>
    ),
  },
};
