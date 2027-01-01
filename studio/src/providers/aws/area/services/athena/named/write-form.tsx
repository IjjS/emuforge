import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Form from '@cloudscape-design/components/form';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { DialogRefusalScope } from '../../../components/dialog-refusal';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AthenaWrite } from '../queries';
import { useAthenaPage } from '../shared/visit';
import { unavailableReason } from './unavailable';
import { WriteFailure } from './write-failure';

interface WriteFormProps {
  /** The submit button, and what a failure is named by. */
  submitLabel: string;
  action: string;
  pendingText: string;
  unsure: string;
  /** The draft has errors, so a submission is refused here and its fields show them. */
  invalid: boolean;
  /** The draft differs from what the form opened with, so "Cancel" asks first. */
  changed: boolean;
  /** Why nothing can be sent now. */
  blocked: string | undefined;
  write: Pick<AthenaWrite<never, unknown>, 'pending' | 'failure'>;
  /** Where "Cancel" leads. */
  leaveTo: string;
  onSubmit: () => void;
  /** Give the focus to the first field with an error, once a submission was refused for it. */
  onInvalid: () => void;
  /** The fields. They show their errors from the first submission refused for one. */
  children: (showErrors: boolean) => ReactNode;
}

/** The form of a page that sends one write. The draft stays with the page on every failure. */
export function WriteForm({
  submitLabel,
  action,
  pendingText,
  unsure,
  invalid,
  changed,
  blocked,
  write: { pending, failure },
  leaveTo,
  onSubmit,
  onInvalid,
  children,
}: WriteFormProps) {
  const navigate = useNavigate();
  const { visit } = useAthenaPage();
  const [refusals, setRefusals] = useState(0);
  const [askDiscard, setAskDiscard] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  const submitButton = useRef<ButtonProps.Ref>(null);
  const reason =
    unavailableReason(failure) ??
    blocked ??
    (visit.endpoint === undefined ? 'Studio is not connected to the EmuForge engine yet.' : undefined);

  // After the errors are drawn, so they are read with the field.
  const focusInvalid = useEffectEvent(onInvalid);
  useEffect(() => {
    if (refusals > 0) focusInvalid();
  }, [refusals]);

  const leave = () => void navigate(leaveTo);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A button among the fields, as the Retry of a failed read, submits the form around it.
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter && fields.current?.contains(submitter)) return;
    if (pending || askDiscard || reason !== undefined) return;
    if (invalid) {
      setRefusals((count) => count + 1);
      return;
    }
    // Enter in a field submits too, and the fields cannot keep the focus while the request is pending.
    submitButton.current?.focus();
    onSubmit();
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit}>
        <Form
          {...(refusals > 0 && invalid && { errorText: 'Some fields need attention.' })}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (changed) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button
                ref={submitButton}
                variant="primary"
                formAction="submit"
                loading={pending}
                loadingText={pendingText}
                disabled={!pending && reason !== undefined}
                disabledReason={reason}
              >
                {submitLabel}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <div ref={fields} inert={pending}>
              <SpaceBetween size="l">{children(refusals > 0)}</SpaceBetween>
            </div>
            <DialogRefusalScope>
              {failure !== undefined && <WriteFailure failure={failure} action={action} unsure={unsure} />}
            </DialogRefusalScope>
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={askDiscard}
        onAnswer={(answer) => {
          setAskDiscard(false);
          if (answer === 'discard') leave();
        }}
      />
    </>
  );
}
