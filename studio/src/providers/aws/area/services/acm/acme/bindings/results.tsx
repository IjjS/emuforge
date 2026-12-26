import { ValueText } from '../../../../components/value-text';
import { ACME_BINDINGS_PATH } from '../../paths';
import { BINDING_OPERATIONS } from './api';
import { CreatedReceipt } from './receipt';
import type { ScopedKind } from '../validations/scoped-results';

/** What the list of external account bindings says after a creation or a deletion. */
export const BINDING_RESULTS: ScopedKind = {
  listPath: ACME_BINDINGS_PATH,
  receipts: {
    [BINDING_OPERATIONS.create]: (arn) => <CreatedReceipt arn={arn} />,
    [BINDING_OPERATIONS.delete]: (arn) => (
      <>
        ACME external account binding <ValueText kind="address" value={arn} /> deleted.
      </>
    ),
  },
};
