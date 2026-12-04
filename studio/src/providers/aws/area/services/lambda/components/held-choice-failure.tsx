import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { ReadFailure, type ReadFailureState } from '../../../components/failure-states';

interface HeldChoiceFailureProps {
  state: ReadFailureState | undefined;
  loading: boolean;
  recovered: boolean;
  onRetry: () => void;
  pickerRef: RefObject<{ focus: () => void } | null>;
}

export function HeldChoiceFailure({ state, loading, recovered, onRetry, pickerRef }: HeldChoiceFailureProps) {
  const container = useRef<HTMLDivElement>(null);
  const [retry, setRetry] = useState<{ state: ReadFailureState; button: HTMLButtonElement }>();

  useLayoutEffect(() => {
    if (state === undefined && !loading && retry !== undefined) {
      if (recovered && document.activeElement === retry.button) {
        pickerRef.current?.focus();
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Remove Retry before paint after checking focus.
      setRetry(undefined);
    }
  }, [state, loading, retry, recovered, pickerRef]);

  // Keep Retry mounted through the recovery commit so focus can be checked before the button is removed.
  const shown = state ?? (loading || recovered ? retry?.state : undefined);
  if (shown === undefined) return null;

  return (
    <div ref={container}>
      <ReadFailure
        state={shown}
        onRetry={() => {
          const button = document.activeElement;
          if (button instanceof HTMLButtonElement && container.current?.contains(button)) {
            setRetry({ state: shown, button });
          }
          onRetry();
        }}
      />
    </div>
  );
}
