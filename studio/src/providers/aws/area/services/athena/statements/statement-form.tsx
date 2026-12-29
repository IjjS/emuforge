import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';

import { DialogRefusalScope } from '../../../components/dialog-refusal';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AthenaWrite } from '../queries';
import type { StatementInput } from './requests';
import { WriteFailure } from './write-failure';

export const NO_SQL = 'Enter the SQL.';
export const SQL_HELP = 'Write ? where a value is given at each run. Saving does not run the SQL.';

interface StatementFormProps {
  action: 'Create' | 'Update';
  submitLabel: string;
  write: AthenaWrite<StatementInput, void>;
  /** Something differs from what the form showed when it opened. */
  dirty: boolean;
  /** What to send, `undefined` while a field fails its check. */
  input: StatementInput | undefined;
  /** Nothing to save yet. */
  disabled?: boolean;
  onSend: (input: StatementInput) => void;
  /** Where Cancel leads. */
  cancelTo: string;
  /** The fields, in a `SpaceBetween` of their own. `checked` says that a submission found one failing, so each may show its error. */
  children: (checked: boolean) => ReactNode;
}

/** A form of one statement. What is entered stays through a refusal, and Cancel asks before it is dropped. */
export function StatementForm({
  action,
  submitLabel,
  write,
  dirty,
  input,
  disabled = false,
  onSend,
  cancelTo,
  children,
}: StatementFormProps) {
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  const [checked, setChecked] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const { pending, failure } = write;
  const unavailable = failure?.kind === 'not-implemented';

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // A button among the fields, as the Retry of a failed read, submits the form around it.
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter && fields.current?.contains(submitter)) return;
    if (pending || disabled || unavailable) return;
    if (input !== undefined) {
      onSend(input);
      return;
    }
    flushSync(() => setChecked(true));
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  return (
    <>
      <form ref={form} noValidate onSubmit={handleSubmit}>
        {/* Enter in a field presses the first submit button of the form, which must not be a Retry among the fields. */}
        <button type="submit" hidden />
        <DialogRefusalScope>
          <Form
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  formAction="none"
                  variant="link"
                  disabled={pending}
                  onClick={() => (dirty ? setDiscarding(true) : void navigate(cancelTo))}
                >
                  Cancel
                </Button>
                <Button
                  formAction="submit"
                  variant="primary"
                  loading={pending}
                  loadingText="Saving…"
                  disabled={disabled || unavailable}
                >
                  {submitLabel}
                </Button>
              </SpaceBetween>
            }
          >
            <SpaceBetween size="l">
              <Container>
                <div ref={fields}>{children(checked)}</div>
              </Container>
              {failure !== undefined && <WriteFailure failure={failure} action={action} />}
            </SpaceBetween>
          </Form>
        </DialogRefusalScope>
      </form>
      <DiscardDialog
        visible={discarding}
        onAnswer={(answer) => {
          setDiscarding(false);
          if (answer === 'discard') void navigate(cancelTo);
        }}
      />
    </>
  );
}
