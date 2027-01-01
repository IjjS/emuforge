import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Form from '@cloudscape-design/components/form';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { DialogRefusalScope } from '../../../components/dialog-refusal';
import { DiscardDialog } from '../../../components/discard-dialog';
import { unavailableReason } from '../groups/refusals';
import type { AthenaWrite } from '../queries';
import { useAthenaPage } from '../shared/visit';
import { SaveRefusal } from './save-refusal';

interface WriteFormProps {
  submitLabel: string;
  /** The action, as in "{action} failed". */
  action: string;
  pendingText: string;
  /** What to do when no answer said whether the write was accepted. */
  unsure: string;
  /** The draft has errors, so it is not sent and its fields show them. */
  invalid: boolean;
  /** The draft differs from what the form opened with, so "Cancel" asks first. */
  changed: boolean;
  /** Why nothing can be sent now. */
  blocked?: string | undefined;
  write: Pick<AthenaWrite<never, unknown>, 'pending' | 'failure'>;
  /** Where "Cancel" leads. */
  leaveTo: string;
  onSubmit: () => void;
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
  children,
}: WriteFormProps) {
  const navigate = useNavigate();
  const { visit } = useAthenaPage();
  const [tries, setTries] = useState(0);
  const [discarding, setDiscarding] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  const submitButton = useRef<ButtonProps.Ref>(null);
  const reason =
    unavailableReason(failure) ??
    blocked ??
    (visit.endpoint === undefined ? 'Studio is not connected to the EmuForge engine yet.' : undefined);

  // After the errors are drawn, so they are read with the field.
  useEffect(() => {
    if (tries > 0) fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tries]);

  const leave = () => void navigate(leaveTo);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A button among the fields, as the Retry of a failed read, submits the form around it.
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter && fields.current?.contains(submitter)) return;
    if (pending || discarding || reason !== undefined) return;
    if (invalid) {
      setTries(tries + 1);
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
          {...(tries > 0 && invalid && { errorText: 'Some fields need attention.' })}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (changed) setDiscarding(true);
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
              {children(tries > 0)}
            </div>
            <DialogRefusalScope>
              {failure !== undefined && <SaveRefusal failure={failure} what={action} unsure={unsure} />}
            </DialogRefusalScope>
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={discarding}
        onAnswer={(answer) => {
          setDiscarding(false);
          if (answer === 'discard') leave();
        }}
      />
    </>
  );
}
