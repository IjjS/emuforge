import type { TextareaProps } from '@cloudscape-design/components/textarea';
import { useLayoutEffect, useRef, useState } from 'react';

import type { DiscardAnswer } from '../../../components/discard-dialog';

export const ROLE_MISSING_DRAFT = 'This role no longer exists. You can’t save these changes.';

/** Keep the editor mounted underneath its discard question and restore focus after the question closes. */
export function useRoleDraftDismiss(changed: boolean, pending: boolean, onClose: () => void) {
  const [asking, setAsking] = useState(false);
  const documentRef = useRef<TextareaProps.Ref>(null);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    if (!asking && restoreFocus.current) {
      restoreFocus.current = false;
      documentRef.current?.focus();
    }
  }, [asking]);

  const handleDismiss = () => {
    if (pending || asking) {
      return;
    }
    if (changed) {
      setAsking(true);
    } else {
      onClose();
    }
  };

  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    restoreFocus.current = answer === 'keep';
    setAsking(false);
    if (answer === 'discard') {
      onClose();
    }
  };

  return { asking, documentRef, handleDismiss, handleDiscardAnswer };
}
