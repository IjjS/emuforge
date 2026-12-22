import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ZoneTag } from '../tags-api';
import { changeZoneTags, CHANGE_ZONE_TAGS } from '../zone-changes-api';
import { checkZoneTagRows, zoneTagChanges } from '../zone-tags';

interface ManageTagsDialogProps {
  zoneId: string;
  tags: ZoneTag[];
  endpoint: string | undefined;
  onSaved: () => void;
  onDismiss: () => void;
}

export function ManageTagsDialog({ zoneId, tags, endpoint, onSaved, onDismiss }: ManageTagsDialogProps) {
  const [rows, setRows] = useState(tags);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const inFlight = useRef(false);
  const field = useRef<TagsFieldRef>(null);
  const pageSignal = usePageSignal();
  const operation = CHANGE_ZONE_TAGS;
  const unavailable = failure?.kind === 'not-implemented';
  const item = failure === undefined ? undefined : actionFailureItem(failure, operation, endpoint);
  const { errors, valueErrors, firstInvalid } = checkZoneTagRows(tags, rows);

  function dismiss() {
    if (!inFlight.current) onDismiss();
  }

  async function save() {
    if (endpoint === undefined || unavailable || inFlight.current) return;
    setSubmitted(true);
    if (firstInvalid !== undefined) {
      if (errors[firstInvalid] !== undefined) field.current?.focusKey(firstInvalid);
      else field.current?.focusValue(firstInvalid);
      return;
    }

    const { addTags, removeKeys } = zoneTagChanges(tags, rows);
    if (addTags.length === 0 && removeKeys.length === 0) {
      dismiss();
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      await changeZoneTags(endpoint, zoneId, addTags, removeKeys, signal);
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
      header="Manage tags"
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
        <Box color="text-body-secondary">Up to 10 tags.</Box>
        <TagsField
          header="Tags"
          rows={rows}
          onChange={setRows}
          errors={submitted ? errors : undefined}
          valueErrors={submitted ? valueErrors : undefined}
          ref={field}
          maxRows={10}
          maxRowsReason="Remove a tag before adding another."
          disabled={pending}
        />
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
