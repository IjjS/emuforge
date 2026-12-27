import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { CopyValue } from '../../../components/copy-value';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { LINE_BREAK, normalizeLineBreaks } from '../../../components/name-segment';
import { NameText } from '../../../components/name-text';
import type { FlashItem } from '../../../components/page-flash';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { Tag } from '../../../lib/ec2-client';
import type { ResourceTagWrites, TagAction } from '../resource-tag-queries';
import { unavailableRead } from './ec2-read-unavailable';
import { volumeOutage } from './volume-outage';

// "Add tag", "Edit tag" and "Delete tag" of one security group or key pair (issue 868, requirement R4). An action
// belongs to the ID it was opened for: nothing is sent unless the page's current reading still returns that ID.

export interface TagResource {
  /** "security group" or "key pair". */
  word: string;
  idLabel: string;
  /** The tags of the action's resource as now read, or none while that ID is not in a current reading. */
  tags: readonly Tag[] | undefined;
  /** The page has a current reading, and it does not return the action's ID. */
  gone: boolean;
  /** Why the page has no current reading, when its read failed. */
  failure: RequestFailure | undefined;
  onRetry: () => void;
}

interface DialogProps {
  writes: ResourceTagWrites;
  resource: TagResource;
  connection: AreaConnection;
}

/** Why the action cannot be sent now, or none. */
function useBlocked({ word, tags, gone, failure, onRetry }: TagResource, connection: AreaConnection): ReactNode {
  const handleFollow = useFollow();
  const outage = volumeOutage(connection, word);
  if (outage !== undefined) {
    return (
      <Alert type="warning" statusIconAriaLabel="Warning" header={outage.first}>
        Connect to the emulator to change tags.{' '}
        <Link href="/" onFollow={handleFollow}>
          Connection status
        </Link>
      </Alert>
    );
  }
  if (gone) {
    return (
      <Alert type="warning" statusIconAriaLabel="Warning">
        {`The emulator no longer returns this ${word} with this ID, so its tags cannot be changed here.`}
      </Alert>
    );
  }
  if (failure !== undefined) {
    const state = readFailureState(failure, connection, word);
    return (
      <Alert
        type="warning"
        statusIconAriaLabel="Warning"
        header={state.first}
        action={unavailableRead(failure) === undefined && <Button onClick={onRetry}>Retry</Button>}
      >
        {state.detail} {`Tags can be changed once the ${word} has been read.`}
      </Alert>
    );
  }
  if (tags === undefined) {
    return (
      <Alert type="info" statusIconAriaLabel="Info">
        {`Reading the ${word} again. Its tags can be changed once it has been read.`}
      </Alert>
    );
  }
  return undefined;
}

/**
 * A dialog's title, which takes focus when the control that had it went away or was disabled: it is always there and
 * has nothing to press by mistake, and from the page's body Esc would not reach the dialog. A control that still works
 * keeps focus. The effect is the dialog's own, so it runs after those of what the dialog holds.
 */
function useFocusableTitle(title: string): ReactNode {
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body || active.matches('[role="dialog"] :disabled')) {
      element.current?.focus();
    }
  });
  return (
    <span ref={element} tabIndex={-1}>
      {title}
    </span>
  );
}

function Refusal({ item }: { item: FlashItem | undefined }) {
  if (item === undefined) return null;
  return (
    <DialogRefusal occurrence={item}>
      <Alert type="error" header={item.header} statusIconAriaLabel="Error">
        {item.content}
      </Alert>
    </DialogRefusal>
  );
}

function nameItem(name: string | undefined) {
  return name === undefined || name === '' ? [] : [{ label: 'Name', value: <NameText name={name} /> }];
}

function TagFields({ writes, resource, connection, action }: DialogProps & { action: TagAction }) {
  const formId = useId();
  const keyInput = useRef<InputProps.Ref>(null);
  const blocked = useBlocked(resource, connection);
  const { pending, refusal } = writes;
  const { target } = action;
  const edited = action.kind === 'add' ? undefined : action.tag;
  const [newKey, setNewKey] = useState('');
  // What was typed, over the value as last read.
  const [draft, setDraft] = useState<string>();
  const [tried, setTried] = useState(false);

  const key = edited?.key ?? newKey;
  const held = resource.tags?.find((tag) => tag.key === key);
  const stored = edited === undefined ? '' : (held ?? edited).value;
  const value = draft ?? stored;
  let keyError: string | undefined;
  if (key === '') keyError = 'Enter a key.';
  else if (edited === undefined && held !== undefined) keyError = 'This key already exists.';
  const canSave = blocked === undefined && (edited === undefined || value !== stored);
  const title = useFocusableTitle(edited === undefined ? 'Add tag' : 'Edit tag');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave || pending) return;
    if (keyError !== undefined) {
      setTried(true);
      keyInput.current?.focus();
      return;
    }
    void writes.submit({ kind: 'put', tag: { key, value } });
  };

  const valueField = {
    value,
    readOnly: pending,
    autoComplete: false,
    spellcheck: false,
    onChange: ({ detail }: { detail: InputProps.ChangeDetail }) => setDraft(detail.value),
  };

  return (
    <AreaModal
      visible
      header={title}
      closeAriaLabel="Close"
      onDismiss={writes.close}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={writes.close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              form={formId}
              loading={pending}
              loadingText="Saving tag"
              // While it saves, `loading` alone keeps it from being pressed, and keeps focus on it.
              disabled={!canSave && !pending}
            >
              Save tag
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit}>
        <SpaceBetween size="m">
          <Refusal item={refusal} />
          {/* Always there, so what appears in it is announced. */}
          <div aria-live="polite">{blocked}</div>
          <KeyValuePairs
            columns={2}
            minColumnWidth={220}
            ariaLabel="Tagged resource"
            items={[
              { label: resource.idLabel, value: <ValueText kind="name" value={target.id} /> },
              ...nameItem(target.name),
              ...(edited === undefined ? [] : [{ label: 'Key', value: <NameText name={edited.key} /> }]),
            ]}
          />
          {edited === undefined && (
            <FormField label="Key" errorText={tried || newKey !== '' ? keyError : undefined}>
              <Input
                ref={keyInput}
                value={newKey}
                readOnly={pending}
                autoComplete={false}
                spellcheck={false}
                onChange={({ detail }) => setNewKey(detail.value)}
              />
            </FormField>
          )}
          <FormField label="Value" description="Leave blank to save an empty value.">
            {/* A one-line field would drop the line breaks of a value stored with them. */}
            {LINE_BREAK.test(stored) ? <Textarea {...valueField} rows={3} /> : <Input {...valueField} />}
          </FormField>
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}

function DeleteTag({ writes, resource, connection, action, tag }: DialogProps & { action: TagAction; tag: Tag }) {
  const { target } = action;
  const title = useFocusableTitle('Delete tag');
  return (
    <ConfirmNameDialog
      visible
      header={title}
      body={
        <>
          Delete tag <ValueText kind="name" value={tag.key} /> from <ValueText kind="name" value={target.id} />?
        </>
      }
      label="To confirm, type the tag's key."
      name={normalizeLineBreaks(tag.key)}
      multiline={LINE_BREAK.test(tag.key)}
      action="Delete tag"
      pending={writes.pending}
      pendingText="Deleting tag"
      nameCopy={
        <KeyValuePairs
          columns={2}
          ariaLabel="Tagged resource"
          items={[
            ...nameItem(target.name),
            { label: 'Key', value: <CopyValue label="Key" kind="name" value={tag.key} /> },
          ]}
        />
      }
      unavailable={useBlocked(resource, connection)}
      feedback={<Refusal item={writes.refusal} />}
      onConfirm={() => void writes.submit({ kind: 'delete', key: tag.key })}
      onDismiss={writes.close}
    />
  );
}

/** The dialog of the page's open tag action, mounted afresh for each so nothing typed reaches another tag. */
export function ResourceTagDialog(props: DialogProps) {
  const { action } = props.writes;
  if (action === undefined) return null;
  const key = JSON.stringify([action.kind, action.target.id, action.kind === 'add' ? '' : action.tag.key]);
  return action.kind === 'delete' ? (
    <DeleteTag key={key} {...props} action={action} tag={action.tag} />
  ) : (
    <TagFields key={key} {...props} action={action} />
  );
}
