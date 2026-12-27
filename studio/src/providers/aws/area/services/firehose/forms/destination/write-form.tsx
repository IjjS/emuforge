import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Form from '@cloudscape-design/components/form';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { DialogRefusalScope } from '../../../../components/dialog-refusal';
import { DiscardDialog } from '../../../../components/discard-dialog';
import type { AreaConnection } from '../../../../components/emulator-line';
import { unavailableReason } from '../../actions/unavailable-reason';
import { WriteFailure } from '../../actions/write-failure';
import type { FirehoseWrite } from '../../queries';
import type { FieldErrors } from '../common/contract';
import { FormFields } from '../common/form-fields';

const NO_ERRORS: FieldErrors = {};

interface WriteFormProps {
  connection: AreaConnection;
  action: string;
  pendingText: string;
  /** The errors of the draft as it is. They show from the first refused submit on. */
  errors: FieldErrors;
  /** The draft differs from what the form opened with, so "Cancel" asks first. */
  changed: boolean;
  write: Pick<FirehoseWrite<never, unknown>, 'pending' | 'failure'>;
  /** Why nothing can be sent now. */
  blocked?: string | undefined;
  /** Every field is locked, as while the draft is about to be replaced. */
  locked?: boolean;
  /** What to do when no answer came. */
  lost: string;
  /** Where "Cancel" leads. */
  leaveTo: string;
  /** What the page offers below the reason of a failed write. */
  recovery?: ReactNode;
  /** Runs for a draft without errors. */
  onSubmit: () => void;
  children: ReactNode;
}

/** The form of a page that sends one write. It keeps the draft on every failure. */
export function WriteForm({
  connection,
  action,
  pendingText,
  errors,
  changed,
  write: { pending, failure },
  blocked,
  locked = false,
  lost,
  leaveTo,
  recovery,
  onSubmit,
  children,
}: WriteFormProps) {
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [askDiscard, setAskDiscard] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const submitButton = useRef<ButtonProps.Ref>(null);
  const invalid = Object.keys(errors).length > 0;
  const reason =
    unavailableReason(failure) ??
    blocked ??
    (connection.engineOrigin === undefined ? 'Studio is not connected to the EmuForge engine yet.' : undefined);

  function leave() {
    void navigate(leaveTo);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A button in the content, as the Retry of a failed read, submits the form around it.
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter && content.current?.contains(submitter)) return;
    if (pending || askDiscard || reason !== undefined) return;
    if (invalid) {
      setAttempt((count) => count + 1);
      return;
    }
    // Enter in a field submits too, and a field can lose focus while the request is pending.
    submitButton.current?.focus();
    onSubmit();
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit}>
        <Form
          {...(attempt > 0 && invalid && { errorText: 'Some fields need attention.' })}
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
                {action}
              </Button>
            </SpaceBetween>
          }
        >
          <div ref={content}>
            <SpaceBetween size="l">
              <FormFields
                connection={connection}
                errors={attempt > 0 ? errors : NO_ERRORS}
                attempt={attempt}
                pending={pending || locked}
              >
                {children}
              </FormFields>
              <DialogRefusalScope>
                {failure !== undefined && <WriteFailure failure={failure} lost={lost} />}
              </DialogRefusalScope>
              {recovery}
            </SpaceBetween>
          </div>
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
