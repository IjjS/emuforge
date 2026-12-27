import Box from '@cloudscape-design/components/box';
import { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import {
  actionFailureItem,
  readFailureState,
  useAnnouncer,
  type ReadFailureState,
} from '../../../components/failure-states';
import { nameIdentity } from '../../../components/name-identity';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { refreshGuidance } from '../db-snapshot-accepted';
import { unsupportedReason } from '../db-snapshot-unsupported';
import { RESOURCE_TAG_OPERATIONS, type ResourceTag } from '../resource-tag-api';
import { useResourceTagActions, useResourceTags } from '../resource-tag-queries';
import { TAGGED_WORDS, type SnapshotTags, type TaggedResource } from '../resource-tag-target';
import { RdsReadFailure } from './db-snapshot-read-failure';
import { RemoveTagDialog, SaveTagDialog } from './resource-tag-dialogs';
import { TagsTable } from './tags-table';

// "Tags" of one DB instance, DB cluster or snapshot (issue 584): read by the ARN the emulator returned and by nothing
// else, and changed one tag at a time.

const NO_ARN = 'No ARN was returned for this resource.';
const LOAD_FAILED = 'Could not load tags.';

export interface ResourceTagsRef {
  /** Reads the tags again, as the page's own "Refresh" does. */
  refresh: () => void;
}

type TagWrite = 'save' | 'remove';
type OpenDialog = { kind: 'add' } | { kind: 'edit'; tag: ResourceTag } | { kind: 'remove'; key: string };

interface SectionProps {
  resource: TaggedResource;
  connection: AreaConnection;
  /** The writes the emulator answered 501, whichever resource they were asked for. */
  unsupported: ReadonlySet<TagWrite>;
  onUnsupported: (write: TagWrite) => void;
  /** Receives what removes the result just shown, for a page that stays while its resource changes. */
  onResult?: ((retire: () => void) => void) | undefined;
  ref?: Ref<ResourceTagsRef> | undefined;
}

function tagsFailure(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'tags');
  return failure.kind === 'other' && !state.recovery ? { ...state, first: LOAD_FAILED, firstText: LOAD_FAILED } : state;
}

/** Mounted afresh for each resource, so no read, selection, dialog or result of one reaches another. */
function TagsSection({ resource, connection, unsupported, onUnsupported, onResult, ref }: SectionProps) {
  const { kind, id, arn } = resource;
  const { engineOrigin } = connection;
  const { value: tags, failure, loading, refresh } = useResourceTags(engineOrigin, resource);
  const actions = useResourceTagActions(engineOrigin, kind);
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const [selectedKey, setSelectedKey] = useState<string>();
  const [dialog, setDialog] = useState<OpenDialog>();
  const [refusal, setRefusal] = useState<FlashItem>();
  const [pending, setPending] = useState(false);
  /** The write accepted since the tags were last read, and what they were. */
  const [accepted, setAccepted] = useState<{ operation: string; before: readonly ResourceTag[] | undefined }>();
  const inFlight = useRef(false);
  const readUnsupported = useRef(false);
  useLayoutEffect(() => {
    readUnsupported.current = failure?.kind === 'not-implemented';
  }, [failure]);
  /** Reads the tags again, unless the emulator answered that it does not implement the read. */
  const readAgain = useCallback(() => {
    if (!readUnsupported.current) refresh();
  }, [refresh]);
  useImperativeHandle(ref, () => ({ refresh: readAgain }), [readAgain]);

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  /** The tags as last read, which an open "Add tag" is checked against while they are read again or cannot be. */
  const [known, setKnown] = useState<readonly ResourceTag[]>([]);
  if (tags !== undefined && tags !== known) setKnown(tags);
  if (accepted !== undefined && tags !== undefined && tags !== accepted.before) setAccepted(undefined);
  const failureState = failure === undefined ? undefined : tagsFailure(failure, connection);
  const failureLine = failureState?.firstText;
  const [seenFailure, setSeenFailure] = useState<string>();
  if (seenFailure !== failureLine) {
    setSeenFailure(failureLine);
    if (failureLine !== undefined) announce(failureLine);
  }
  const connectionKind = connection.result?.kind;
  const [seenConnection, setSeenConnection] = useState(connectionKind);
  if (seenConnection !== connectionKind) {
    setSeenConnection(connectionKind);
    if (connectionKind === 'connected' && (seenConnection !== undefined || failure !== undefined)) refresh();
  }

  const word = TAGGED_WORDS[kind];
  const target = (
    <>
      {word} <ValueText kind="name" value={id} />
    </>
  );
  const selected = tags?.find(({ key }) => key === selectedKey);

  const open = (next: OpenDialog) => {
    setRefusal(undefined);
    setDialog(next);
  };
  const handleDismiss = () => {
    setDialog(undefined);
    // A write without an answer may still have been made.
    if (refusal !== undefined) readAgain();
  };

  const handleWrite = async (
    write: TagWrite,
    { key, attempt, result }: { key: string; attempt: string; result: string },
    send: (arn: string, signal: AbortSignal) => Promise<void>,
  ) => {
    if (inFlight.current || arn === undefined) return;
    const operation = RESOURCE_TAG_OPERATIONS[write];
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      await send(arn, signal);
      if (signal.aborted) return;
      setDialog(undefined);
      setSelectedKey(write === 'save' ? key : undefined);
      setAccepted({ operation, before: tags });
      readAgain();
      flash.show([{ type: 'success', content: result }], onResult);
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, operation);
      const item = actionFailureItem(refused, attempt, engineOrigin);
      if (refused.kind === 'not-implemented') {
        onUnsupported(write);
        setDialog(undefined);
        flash.show([item], onResult);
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

  const handleSave = (tag: Required<ResourceTag>) => {
    const key = nameIdentity(tag.key);
    const words = {
      key: tag.key,
      attempt: `Save tag ${key} on ${word} ${id}`,
      result: `Tag ${key} saved on ${word} ${id}.`,
    };
    void handleWrite('save', words, (at, signal) => actions.save(at, tag, signal));
  };
  const handleRemove = (tagKey: string) => {
    const key = nameIdentity(tagKey);
    const words = {
      key: tagKey,
      attempt: `Remove tag ${key} from ${word} ${id}`,
      result: `Tag ${key} removed from ${word} ${id}.`,
    };
    void handleWrite('remove', words, (at, signal) => actions.remove(at, tagKey, signal));
  };

  let unread: string | undefined;
  if (arn === undefined) {
    unread = NO_ARN;
  } else if (tags === undefined) {
    unread =
      failure === undefined
        ? 'Wait for the tags to load.'
        : (unsupportedReason(failure) ?? 'Read the tags before changing them.');
  }
  const reasonFor = (write: TagWrite) =>
    unsupported.has(write) ? `The emulator does not implement ${RESOURCE_TAG_OPERATIONS[write]}.` : unread;
  const unselected = selected === undefined ? 'Select one tag.' : undefined;

  let problem;
  if (arn === undefined) {
    problem = (
      <Box textAlign="center" color="inherit">
        {NO_ARN}
      </Box>
    );
  } else if (failure !== undefined && failureState !== undefined) {
    problem = (
      <RdsReadFailure
        failure={failure}
        state={failureState}
        guidance={refreshGuidance(accepted?.operation, 'tags')}
        onRetry={readAgain}
      />
    );
  }

  const dialogProps = { target, pending, refusal, onDismiss: handleDismiss };
  return (
    <>
      <TagsTable
        target={target}
        tags={tags}
        loading={arn !== undefined && loading}
        problem={problem}
        selectedKey={selectedKey}
        onSelect={setSelectedKey}
        failure={failure}
        onRefresh={arn === undefined ? undefined : readAgain}
        add={{ reason: reasonFor('save'), onPress: () => open({ kind: 'add' }) }}
        edit={{
          reason: reasonFor('save') ?? unselected,
          onPress: () => {
            if (selected !== undefined) open({ kind: 'edit', tag: selected });
          },
        }}
        remove={{
          reason: reasonFor('remove') ?? unselected,
          onPress: () => {
            if (selected !== undefined) open({ kind: 'remove', key: selected.key });
          },
        }}
      />
      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <SaveTagDialog
          {...dialogProps}
          tags={known}
          edited={dialog.kind === 'edit' ? dialog.tag : undefined}
          onSave={handleSave}
        />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveTagDialog {...dialogProps} tagKey={dialog.key} onConfirm={() => handleRemove(dialog.key)} />
      )}
      {announcement}
    </>
  );
}

/** The tags of `resource`, which its page keeps mounted while it reads the resource again. */
export function ResourceTags({
  resource,
  connection,
  onResult,
  ref,
}: {
  resource: TaggedResource;
  connection: AreaConnection;
  onResult?: SectionProps['onResult'];
  ref?: Ref<ResourceTagsRef> | undefined;
}) {
  const [unsupported, setUnsupported] = useState<ReadonlySet<TagWrite>>(() => new Set());
  return (
    <TagsSection
      key={JSON.stringify([resource.kind, resource.id, resource.arn])}
      ref={ref}
      resource={resource}
      connection={connection}
      unsupported={unsupported}
      onResult={onResult}
      onUnsupported={(write) => setUnsupported((current) => new Set([...current, write]))}
    />
  );
}

/** The tags of the snapshot they were opened for, below the snapshot list. */
export function SnapshotTagsRegion({
  tags: { resource, region, onResult },
  connection,
  ref,
}: {
  tags: SnapshotTags;
  connection: AreaConnection;
  ref?: Ref<ResourceTagsRef> | undefined;
}) {
  if (resource === undefined) return null;
  return (
    <div ref={region} role="region" tabIndex={-1} aria-label={`Tags of ${TAGGED_WORDS[resource.kind]} ${resource.id}`}>
      <Box margin={{ top: 'l' }}>
        <ResourceTags ref={ref} resource={resource} connection={connection} onResult={onResult} />
      </Box>
    </div>
  );
}
