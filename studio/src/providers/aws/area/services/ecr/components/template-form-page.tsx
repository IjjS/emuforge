import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Form from '@cloudscape-design/components/form';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { CREATE_TEMPLATE, createTemplate, UPDATE_TEMPLATE, updateTemplate, type StoredTemplate } from '../template-api';
import { templateActionFailureItem } from '../template-feedback';
import { checkTemplateForm, createTemplateInput, startingTemplateForm, updateTemplateChanges } from '../template-form';
import { TEMPLATES_PATH, templatePath } from '../template-paths';
import { invalidateTemplateQueries } from '../template-queries';
import { TemplateFormFields } from './template-form-fields';

const FIRST_INVALID =
  'input[aria-invalid="true"], textarea[aria-invalid="true"], [data-template-filter-list-error] button';

export function TemplateFormPage({ connection, template }: { connection: AreaConnection; template?: StoredTemplate }) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const queryClient = useQueryClient();
  const pageSignal = usePageSignal();

  const [start] = useState(() => startingTemplateForm(template));
  const [value, setValue] = useState(start);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const inFlight = useRef(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const restoreCancelFocus = useRef(false);
  const retireResult = useRef<() => void>(undefined);

  const endpoint = connection.engineOrigin;
  const edit = template !== undefined;
  const cancelPath = edit ? templatePath(template.prefix) : TEMPLATES_PATH;
  const operation = edit ? UPDATE_TEMPLATE : CREATE_TEMPLATE;
  const changes = updateTemplateChanges(value, start);
  const changed = value.prefix !== start.prefix || Object.keys(changes).length !== 0;
  const errors = checkTemplateForm(value, edit ? start : undefined);

  function showFailure(failure: RequestFailure, missing = false) {
    setUnavailable(failure.kind === 'not-implemented');
    flash.show(
      [
        templateActionFailureItem({
          failure,
          action: edit ? 'Update template' : 'Create template',
          missing,
        }),
      ],
      (retire) => {
        retireResult.current = retire;
      },
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || unavailable || asking || (edit && !changed)) return;
    retireResult.current?.();
    if (Object.keys(errors).length !== 0) {
      const form = event.currentTarget;
      flushSync(() => setTried(true));
      const firstInvalid = form.querySelector<HTMLElement>(FIRST_INVALID);
      firstInvalid?.focus({ preventScroll: true });
      firstInvalid?.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });
      return;
    }
    setTried(true);
    if (endpoint === undefined) {
      showFailure({ kind: 'engine-did-not-answer', operation });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      const outcome = edit
        ? await updateTemplate(endpoint, { prefix: template.prefix, ...changes }, signal)
        : { kind: 'success' as const, template: await createTemplate(endpoint, createTemplateInput(value), signal) };
      if (signal.aborted) return;
      if (outcome.kind === 'missing') {
        showFailure(outcome.failure, true);
        return;
      }
      const prefix = outcome.template.prefix;
      await invalidateTemplateQueries(queryClient, endpoint, prefix);
      if (!signal.aborted) {
        flash.handOver(edit ? templatePath(prefix) : TEMPLATES_PATH, [
          {
            type: 'success',
            content: (
              <>
                {edit ? 'Updated' : 'Created'} template <ValueText kind="name" value={prefix} />.
              </>
            ),
          },
        ]);
      }
    } catch (error) {
      if (!signal.aborted) showFailure(failureOf(error, operation));
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  useEffect(() => {
    if (!asking && restoreCancelFocus.current) {
      restoreCancelFocus.current = false;
      cancelRef.current?.focus();
    }
  }, [asking]);

  function handleCancel() {
    if (inFlight.current) return;
    if (changed) setAsking(true);
    else void navigate(cancelPath);
  }

  function handleDiscardAnswer(answer: DiscardAnswer) {
    if (answer === 'discard') void navigate(cancelPath);
    else restoreCancelFocus.current = true;
    setAsking(false);
  }

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText={edit ? 'Saving changes' : 'Creating template'}
                disabled={unavailable || (edit && !changed)}
              >
                {edit ? 'Save changes' : 'Create template'}
              </Button>
            </SpaceBetween>
          }
        >
          <TemplateFormFields
            connection={connection}
            value={value}
            start={start}
            onChange={setValue}
            errors={tried ? errors : undefined}
            edit={edit}
            pending={pending}
          />
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </>
  );
}
