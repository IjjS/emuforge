import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { updateZoneComment, UPDATE_ZONE_COMMENT } from '../zone-changes-api';

interface CommentDialogProps {
  zoneId: string;
  comment: string | undefined;
  endpoint: string | undefined;
  onSaved: () => void;
  onDismiss: () => void;
}

export function CommentDialog({ zoneId, comment, endpoint, onSaved, onDismiss }: CommentDialogProps) {
  const [value, setValue] = useState(comment ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const inFlight = useRef(false);
  const field = useRef<TextareaProps.Ref>(null);
  const pageSignal = usePageSignal();
  const operation = UPDATE_ZONE_COMMENT;
  const unavailable = failure?.kind === 'not-implemented';
  const item = failure === undefined ? undefined : actionFailureItem(failure, operation, endpoint);
  const error = [...value].length > 256 ? 'The comment is longer than 256 characters.' : undefined;

  function dismiss() {
    if (!inFlight.current) onDismiss();
  }

  async function save() {
    if (endpoint === undefined || unavailable || inFlight.current) return;
    setSubmitted(true);
    if (error !== undefined) {
      field.current?.focus();
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      await updateZoneComment(endpoint, zoneId, value, signal);
    } catch (error) {
      if (!signal.aborted) setRefusal({ failure: failureOf(error, operation) });
      return;
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
    if (!signal.aborted) onSaved();
  }

  return (
    <AreaModal
      visible
      header="Edit comment"
      closeAriaLabel="Close dialog"
      onDismiss={dismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={dismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={pending}
              disabled={unavailable || endpoint === undefined}
              onClick={() => void save()}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField
          label="Comment"
          constraintText="Up to 256 characters."
          errorText={submitted ? error : undefined}
          stretch
        >
          <Textarea ref={field} value={value} readOnly={pending} onChange={({ detail }) => setValue(detail.value)} />
        </FormField>
        {item !== undefined && (
          <DialogRefusal occurrence={refusal}>
            <Alert type={unavailable ? 'info' : 'error'} header={item.header}>
              {item.content}
            </Alert>
          </DialogRefusal>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
