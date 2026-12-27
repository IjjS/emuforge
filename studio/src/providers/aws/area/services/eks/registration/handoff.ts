import { useCallback, useEffect, useState } from 'react';

import { useHandOverNote, type HandOverNote } from '../../../components/page-flash';
import type { RegistrationReceipt } from '../requests/clusters';

// How the one-time activation details go from the registration to the new cluster's page. The area hands its in-memory
// note to that one visit and target alone. The note itself holds nothing: it is the key to the receipt here, so the
// values are in no state, address or history of the area, and a note that never arrives takes its receipt with it.

const receipts = new WeakMap<HandOverNote, RegistrationReceipt>();

/** The note to hand over with the move to the new cluster's page. */
export function receiptNote(receipt: RegistrationReceipt): HandOverNote {
  const note: HandOverNote = { registered: true };
  receipts.set(note, receipt);
  return note;
}

/**
 * The receipt handed to this visit, and the way to drop it. The first page to take it is its only holder, so nothing
 * mounted later, for another target or on a return, finds it again.
 */
export function useRegistrationReceipt(): [RegistrationReceipt | undefined, () => void] {
  const note = useHandOverNote();
  const [receipt, setReceipt] = useState(() => (note === undefined ? undefined : receipts.get(note)));
  const clear = useCallback(() => setReceipt(undefined), []);

  useEffect(() => {
    if (note !== undefined) receipts.delete(note);
  }, [note]);

  // The browser can keep a document it left and show it again as it was.
  useEffect(() => {
    window.addEventListener('pagehide', clear);
    return () => window.removeEventListener('pagehide', clear);
  }, [clear]);

  return [receipt, clear];
}
