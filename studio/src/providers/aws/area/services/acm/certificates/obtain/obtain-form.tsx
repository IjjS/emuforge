import Button from '@cloudscape-design/components/button';
import Form from '@cloudscape-design/components/form';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { DiscardDialog } from '../../../../components/discard-dialog';

interface ObtainFormProps {
  children: ReactNode;
  /** Something differs from what the form opened with, so Cancel asks first. */
  dirty: boolean;
  /** Where Cancel leads. */
  returnTo: string;
  submitText: string;
  pendingText: string;
  pending: boolean;
  /** The operation the emulator answered 501 for. */
  unsupported: string | undefined;
  /** Submits, or returns `false` after marking the fields that need attention. */
  onSubmit: () => boolean;
}

/** The frame of the request and import forms: submit, Cancel with its question, and focus on the first error. */
export function ObtainForm({
  children,
  dirty,
  returnTo,
  submitText,
  pendingText,
  pending,
  unsupported,
  onSubmit,
}: ObtainFormProps) {
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const [discard, setDiscard] = useState(false);
  const [refusedAttempts, setRefusedAttempts] = useState(0);

  useEffect(() => {
    if (refusedAttempts === 0) return;
    const field = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView?.({ block: 'center' });
  }, [refusedAttempts]);

  function leave() {
    void navigate(returnTo);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending || discard || unsupported !== undefined) return;
    if (!onSubmit()) setRefusedAttempts((attempts) => attempts + 1);
  }

  return (
    <>
      <form ref={form} noValidate onSubmit={handleSubmit}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                formAction="none"
                variant="link"
                disabled={pending}
                onClick={() => (dirty ? setDiscard(true) : leave())}
              >
                Cancel
              </Button>
              <Button
                formAction="submit"
                variant="primary"
                loading={pending}
                loadingText={pendingText}
                disabled={unsupported !== undefined}
                disabledReason={
                  unsupported === undefined ? undefined : `${unsupported} is not implemented by the emulator.`
                }
              >
                {submitText}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">{children}</SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={discard}
        onAnswer={(answer) => {
          setDiscard(false);
          if (answer === 'discard') leave();
        }}
      />
    </>
  );
}
