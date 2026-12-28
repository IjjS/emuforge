import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import { acceptedNote } from '../db-snapshot-accepted';
import { DB_SNAPSHOT_OPERATIONS } from '../db-snapshot-api';
import { SNAPSHOT_NAME_CONSTRAINT, snapshotNameError } from '../db-snapshot-form';
import { useDbSnapshotActions } from '../db-snapshot-queries';
import { DB_SNAPSHOTS_PATH } from '../format';
import { RefusalAlert } from './db-snapshot-refusal';

const TAKE = 'Take DB snapshot';
const NAME = 'DB snapshot name';

interface TakeDialogProps {
  sourceId: string;
  pending: boolean;
  refusal: FlashItem | undefined;
  onSubmit: (name: string, tags: readonly TagRow[]) => void;
  onDismiss: () => void;
}

function TakeDbSnapshotDialog({ sourceId, pending, refusal, onSubmit, onDismiss }: TakeDialogProps) {
  const [name, setName] = useState('');
  const [rows, setRows] = useState<readonly TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const nameError = snapshotNameError(name, NAME);
  const tags = checkTagRows(rows);

  const handleSubmit = () => {
    if (pending) return;
    setTried(true);
    if (nameError !== undefined) {
      nameRef.current?.focus();
    } else if (tags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(tags.firstInvalid);
    } else {
      onSubmit(name, tags.tags);
    }
  };
  const handleDismiss = () => {
    if (!pending) onDismiss();
  };

  return (
    <AreaModal
      visible
      header={TAKE}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={pending} onClick={handleSubmit}>
              {TAKE}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          Take a snapshot of <ValueText kind="name" value={sourceId} />.
        </Box>
        {refusal !== undefined && <RefusalAlert refusal={refusal} />}
        <FormField label={NAME} constraintText={SNAPSHOT_NAME_CONSTRAINT} errorText={tried ? nameError : undefined}>
          <Input
            ref={nameRef}
            value={name}
            readOnly={pending}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => setName(detail.value)}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter' && !detail.isComposing) handleSubmit();
            }}
          />
        </FormField>
        <TagsField
          ref={tagsRef}
          numberRemoveButtons
          rows={rows}
          errors={tried ? tags.errors : undefined}
          readOnly={pending}
          onChange={setRows}
        />
      </SpaceBetween>
    </AreaModal>
  );
}

/**
 * "Take DB snapshot" of the DB instance `sourceId`. The page keeps it mounted while its own read has no instance to
 * show, so an open dialog keeps what was entered; only the control goes.
 */
export function TakeDbSnapshotAction({
  sourceId,
  disabled,
  endpoint,
}: {
  sourceId: string | undefined;
  disabled: boolean;
  endpoint: string | undefined;
}) {
  const [target, setTarget] = useState<string>();
  const [refusal, setRefusal] = useState<FlashItem>();
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const inFlight = useRef(false);
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const { create } = useDbSnapshotActions(endpoint);

  const handleSubmit = async (source: string, name: string, tags: readonly TagRow[]) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      await create(source, name, tags, signal);
      if (signal.aborted) return;
      setTarget(undefined);
      flash.handOver(
        DB_SNAPSHOTS_PATH,
        [{ type: 'success', content: `Snapshot requested for ${source}.` }],
        acceptedNote(DB_SNAPSHOT_OPERATIONS.create),
      );
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, DB_SNAPSHOT_OPERATIONS.create);
      const item = actionFailureItem(failure, `${TAKE} ${name}`, endpoint);
      if (failure.kind === 'not-implemented') {
        setUnavailable(true);
        setTarget(undefined);
        flash.show([item]);
      } else {
        setRefusal(item);
      }
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  };

  return (
    <>
      {sourceId !== undefined && (
        <Button
          ariaHaspopup="dialog"
          disabled={disabled || unavailable}
          {...(unavailable && { disabledReason: `The emulator does not implement ${DB_SNAPSHOT_OPERATIONS.create}.` })}
          onClick={() => {
            if (disabled || unavailable) return;
            setRefusal(undefined);
            setTarget(sourceId);
          }}
        >
          {TAKE}
        </Button>
      )}
      {target !== undefined && (
        <TakeDbSnapshotDialog
          sourceId={target}
          pending={pending}
          refusal={refusal}
          onSubmit={(name, tags) => void handleSubmit(target, name, tags)}
          onDismiss={() => setTarget(undefined)}
        />
      )}
    </>
  );
}
