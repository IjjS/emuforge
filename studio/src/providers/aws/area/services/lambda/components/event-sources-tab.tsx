import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import { AreaRootContext } from '../../../area-root';
import { AreaModal } from '../../../components/area-modal';
import { ChoiceSelect } from '../../../components/choice-select';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useFollow } from '../../../components/use-follow';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { ValueText } from '../../../components/value-text';
import type { EventSourceChange, EventSourceMapping, StartingPosition } from '../event-source-api';
import { functionQueueChoices, kinesisStreamChoices, tableStreamChoices } from '../event-source-choices';
import type { useEventSources } from '../event-source-queries';
import { NONE } from '../format';

type Sources = ReturnType<typeof useEventSources>;
type Dialog = { kind: 'add' } | { kind: 'delete'; mapping: EventSourceMapping };
type FocusAfterAction =
  | { kind: 'dialog'; opener: Dialog['kind']; deleted: boolean }
  | { kind: 'update' | 'reveal-refresh'; button: HTMLButtonElement };

const NARROW_VIEWPORT = '(width < 688px)';

function subscribeToNarrowViewport(onChange: () => void) {
  const media = window.matchMedia?.(NARROW_VIEWPORT);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

function isNarrowViewport() {
  return window.matchMedia?.(NARROW_VIEWPORT).matches ?? false;
}

function revealBelowStickyBreadcrumbs(button: HTMLButtonElement, area: HTMLElement) {
  for (const breadcrumb of area.querySelectorAll<HTMLElement>('nav[aria-label="Breadcrumbs"]')) {
    let row: HTMLElement | null = breadcrumb;
    while (row !== null && row !== area && getComputedStyle(row).position !== 'sticky') {
      row = row.parentElement;
    }
    if (row === null || row === area) {
      continue;
    }
    const bounds = row.getBoundingClientRect();
    if (bounds.height === 0) {
      continue;
    }
    const ringClearance = Number.parseFloat(getComputedStyle(button).getPropertyValue('--space-static-xs-b6kz15'));
    if (!Number.isFinite(ringClearance)) {
      return;
    }
    const overlap = bounds.bottom + ringClearance - button.getBoundingClientRect().top;
    if (overlap > 0) {
      window.scrollBy({ top: -Math.ceil(overlap), behavior: 'instant' });
    }
    return;
  }
}

const SOURCE_TYPES = [
  { value: 'sqs', label: 'SQS queue', description: 'Lambda reads messages from the queue.' },
  {
    value: 'dynamodb',
    label: 'DynamoDB stream',
    description: 'Lambda reads the changes of a table whose stream is on.',
  },
  { value: 'kinesis', label: 'Kinesis stream', description: 'Lambda reads the records of a stream.' },
] as const;

type SourceType = (typeof SOURCE_TYPES)[number]['value'];

const SOURCE_FIELDS = {
  sqs: {
    label: 'Queue',
    things: 'queues',
    none: 'No queues in the emulator that this function does not read',
    choices: functionQueueChoices,
  },
  dynamodb: {
    label: 'Table',
    things: 'tables with a stream',
    none: 'No tables with a stream in the emulator',
    choices: tableStreamChoices,
  },
  kinesis: {
    label: 'Stream',
    things: 'Kinesis streams',
    none: 'No Kinesis streams in the emulator',
    choices: kinesisStreamChoices,
  },
};

const STARTING_POSITIONS = [
  { value: 'LATEST', label: 'Latest', description: 'Reads records that arrive after the mapping is made.' },
  { value: 'TRIM_HORIZON', label: 'Trim horizon', description: 'Reads from the oldest record the stream holds.' },
] as const;

const LOCKED_SOURCE: ChoiceSource<ChoiceOption> = {
  key: ['lambda', 'unselected-event-source-type'],
  operation: 'Choose event source',
  endpoint: undefined,
  read: async () => ({ items: [] }),
  optionOf: (option) => option,
};

export interface EventSourceDraft {
  type: SourceType;
  source: ChoiceOption;
  startingPosition: StartingPosition;
}

function MappingDialog({
  dialog,
  name,
  pending,
  initialDraft,
  connection,
  mappings,
  onDismiss,
  onSubmit,
}: {
  dialog: Dialog;
  name: string;
  pending: boolean;
  initialDraft: EventSourceDraft | undefined;
  connection: AreaConnection;
  mappings: readonly EventSourceMapping[];
  onDismiss: () => void;
  onSubmit: (change: EventSourceChange, draft?: EventSourceDraft) => void;
}) {
  const [type, setType] = useState(initialDraft?.type);
  const [source, setSource] = useState(initialDraft?.source);
  const [startingPosition, setStartingPosition] = useState<StartingPosition>(
    initialDraft?.startingPosition ?? 'LATEST',
  );
  const [invalid, setInvalid] = useState(false);
  const typeRef = useRef<SelectProps.Ref>(null);
  const sourceRef = useRef<SelectProps.Ref>(null);
  const typeInvalid = invalid && type === undefined;
  const sourceInvalid = invalid && type !== undefined && source === undefined;
  const field = type === undefined ? undefined : SOURCE_FIELDS[type];
  const sourceLabel = field?.label ?? 'Source';
  const deleting = dialog.kind === 'delete';
  const action = deleting ? 'Delete' : 'Add event source';

  function handleSubmit() {
    if (pending) {
      return;
    }
    if (dialog.kind === 'delete') {
      onSubmit({ operation: 'DeleteEventSourceMapping', mapping: dialog.mapping });
    } else if (source === undefined || type === undefined) {
      // Associate the error before focusing the control so its description is announced.
      flushSync(() => setInvalid(true));
      (type === undefined ? typeRef : sourceRef).current?.focus();
    } else {
      onSubmit(
        {
          operation: 'CreateEventSourceMapping',
          sourceArn: source.value,
          ...(type === 'sqs' ? {} : { startingPosition }),
        },
        { type, source, startingPosition },
      );
    }
  }

  return (
    <AreaModal
      visible
      header={deleting ? 'Delete event source mapping?' : action}
      closeAriaLabel="Close"
      onDismiss={() => {
        if (!pending) onDismiss();
      }}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={pending} onClick={handleSubmit}>
              {action}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      {dialog.kind === 'delete' ? (
        <Box variant="p">
          Remove the mapping between <ValueText kind="address" value={dialog.mapping.sourceArn} none={NONE} /> and{' '}
          <ValueText kind="name" value={name} />? The function and event source will remain available.
        </Box>
      ) : (
        <fieldset disabled={pending} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
          <SpaceBetween size="m">
            <FormField label="Source type" errorText={typeInvalid ? 'Choose a source type.' : undefined}>
              <Select
                ref={typeRef}
                invalid={typeInvalid}
                options={SOURCE_TYPES}
                selectedOption={SOURCE_TYPES.find(({ value }) => value === type) ?? null}
                placeholder="Choose a source type"
                onChange={({ detail }) => {
                  const next = SOURCE_TYPES.find(({ value }) => value === detail.selectedOption.value)?.value;
                  if (next !== type) {
                    setType(next);
                    setSource(undefined);
                    setStartingPosition('LATEST');
                    setInvalid(false);
                  }
                }}
              />
            </FormField>
            <FormField
              label={sourceLabel}
              description="The function's role must allow reading the source, or the emulator refuses the mapping."
              errorText={sourceInvalid ? `Choose a ${sourceLabel.toLowerCase()}.` : undefined}
            >
              <ChoiceSelect
                key={type}
                selectRef={sourceRef}
                invalid={sourceInvalid}
                connection={connection}
                source={field?.choices(connection.engineOrigin, mappings) ?? LOCKED_SOURCE}
                things={field?.things ?? 'sources'}
                none={field?.none}
                lockedBy={type === undefined ? 'Source type' : undefined}
                placeholder={`Choose a ${sourceLabel.toLowerCase()}`}
                value={source}
                onChange={(choice) => {
                  setSource(choice);
                  setInvalid(false);
                }}
              />
            </FormField>
            {type !== undefined && type !== 'sqs' && (
              <FormField label="Starting position">
                <Select
                  options={STARTING_POSITIONS}
                  selectedOption={STARTING_POSITIONS.find(({ value }) => value === startingPosition) ?? null}
                  onChange={({ detail }) => {
                    const position = STARTING_POSITIONS.find(({ value }) => value === detail.selectedOption.value);
                    if (position) setStartingPosition(position.value);
                  }}
                />
              </FormField>
            )}
          </SpaceBetween>
        </fieldset>
      )}
    </AreaModal>
  );
}

function ListFailure({
  failure,
  connection,
}: {
  failure: NonNullable<Sources['failure']>;
  connection: AreaConnection;
}) {
  const state = readFailureState(failure, connection, 'event sources');
  const follow = useFollow();
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        {state.detail !== undefined && <Box variant="p">{state.detail}</Box>}
        {state.recovery && (
          <Link href="/" onFollow={follow}>
            Connection status
          </Link>
        )}
      </SpaceBetween>
    </Box>
  );
}

function sourceArn(item: EventSourceMapping) {
  return <CopyValue label="Source ARN" value={item.sourceArn} none={NONE} />;
}

function mappingState(item: EventSourceMapping) {
  return <ValueText kind="fixed" value={item.state} none={NONE} />;
}

function processingResult(item: EventSourceMapping) {
  return <ValueText kind="text" value={item.lastProcessingResult} none="Not reported" />;
}

const columns = [
  { id: 'source', header: 'Source ARN', cell: sourceArn, isRowHeader: true },
  { id: 'state', header: 'State', cell: mappingState },
  { id: 'result', header: 'Last processing result', cell: processingResult },
];

const narrowColumns = [
  {
    id: 'source',
    header: 'Source ARN',
    cell: (item: EventSourceMapping) => (
      <SpaceBetween size="xs">
        {sourceArn(item)}
        <KeyValuePairs
          columns={2}
          minColumnWidth={96}
          items={[
            { label: 'State', value: mappingState(item) },
            { label: 'Last processing result', value: processingResult(item) },
          ]}
        />
      </SpaceBetween>
    ),
  },
];

export function EventSourcesTab({
  name,
  sources,
  connection,
  ready,
  createDraft,
  onCreateDraftChange,
}: {
  name: string;
  sources: Sources;
  connection: AreaConnection;
  ready: boolean;
  createDraft: EventSourceDraft | undefined;
  onCreateDraftChange: (draft: EventSourceDraft | undefined) => void;
}) {
  const flash = usePageFlash();
  const area = useContext(AreaRootContext);
  const actionsLabel = useId();
  const narrow = useSyncExternalStore(subscribeToNarrowViewport, isNarrowViewport);
  const [selectedId, setSelectedId] = useState<string>();
  const [dialog, setDialog] = useState<Dialog>();
  const selected = sources.items.find(({ uuid }) => uuid === selectedId);
  const toEnable = selected?.state === 'Disabled';
  const busy = !ready || sources.pending !== undefined;
  const updating = sources.pending === 'UpdateEventSourceMapping';
  const refreshSupported = sources.failure?.kind !== 'not-implemented';
  const canAdd = !busy && !sources.unsupported.has('CreateEventSourceMapping');
  const canDelete = !busy && selected !== undefined && !sources.unsupported.has('DeleteEventSourceMapping');
  const updateUnsupported = sources.unsupported.has('UpdateEventSourceMapping');
  const canUpdate = !busy && (toEnable || selected?.state === 'Enabled') && !updateUnsupported;
  const canRefresh = refreshSupported && !sources.refreshing;
  const toolbar = useRef<HTMLDivElement>(null);
  const addButton = useRef<ButtonProps.Ref>(null);
  const deleteButton = useRef<ButtonProps.Ref>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const updateButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<FocusAfterAction | undefined>(undefined);

  useLayoutEffect(() => {
    const closed = restoreFocus.current;
    if (closed === undefined || dialog !== undefined || sources.pending !== undefined) {
      return;
    }
    if (closed.kind !== 'dialog' && !updateUnsupported) {
      return;
    }
    restoreFocus.current = undefined;
    if (closed.kind === 'reveal-refresh') {
      if (narrow) {
        // The page flash has been committed. Wait for its layout and any scroll anchoring before measuring.
        requestAnimationFrame(() => {
          if (document.activeElement === closed.button && area.current !== null) {
            revealBelowStickyBreadcrumbs(closed.button, area.current);
          }
        });
      }
      return;
    }
    if (
      closed.kind === 'update' &&
      document.activeElement !== closed.button &&
      document.activeElement !== document.body
    ) {
      return;
    }
    const deleted = closed.kind === 'dialog' && closed.deleted;
    if (closed.kind === 'dialog' && closed.opener === 'delete' && canDelete && !deleted) {
      deleteButton.current?.focus();
    } else if (canAdd) {
      addButton.current?.focus();
    } else if (canRefresh) {
      refreshButton.current?.focus();
    } else if (canUpdate && !deleted) {
      updateButton.current?.focus();
    } else if (canDelete && !deleted) {
      deleteButton.current?.focus();
    } else {
      toolbar.current?.focus();
    }
  }, [area, dialog, sources.pending, canAdd, canDelete, canRefresh, canUpdate, narrow, updateUnsupported]);

  function closeDialog(deleted = false) {
    if (dialog !== undefined) {
      restoreFocus.current = { kind: 'dialog', opener: dialog.kind, deleted };
      setDialog(undefined);
    }
  }

  async function handleSubmit(change: EventSourceChange, draft?: EventSourceDraft) {
    const result = await sources.submit(change, () => {
      if (change.operation !== 'UpdateEventSourceMapping') {
        return;
      }
      // Read focus before unsupported state disables the native button.
      const update = updateButton.current;
      const refresh = refreshButton.current;
      if (update !== null && document.activeElement === update) {
        restoreFocus.current = { kind: 'update', button: update };
      } else if (refresh !== null && document.activeElement === refresh) {
        restoreFocus.current = { kind: 'reveal-refresh', button: refresh };
      }
    });
    if (result === undefined) {
      return;
    }
    const { failure } = result;
    // An accepted deletion can remove the opener's selection when the refreshed list arrives.
    closeDialog(change.operation === 'DeleteEventSourceMapping' && failure === undefined);
    if (change.operation === 'CreateEventSourceMapping') {
      onCreateDraftChange(failure !== undefined && failure.kind !== 'not-implemented' ? draft : undefined);
    }
    if (failure !== undefined) {
      const item = actionFailureItem(failure, failure.operation, connection.engineOrigin);
      const roleRefused =
        change.operation === 'CreateEventSourceMapping' &&
        failure.kind === 'other' &&
        failure.code === 'InvalidParameterValueException' &&
        (failure.message?.includes(
          'The function execution role does not have permissions to call ReceiveMessage on SQS',
        ) ||
          failure.message?.startsWith(`Cannot access stream ${change.sourceArn}. Please ensure the role can perform `));
      flash.show([
        roleRefused
          ? {
              ...item,
              content: (
                <SpaceBetween size="xs">
                  <div>{item.content}</div>
                  <div>Check the function execution role’s permissions for this source.</div>
                </SpaceBetween>
              ),
            }
          : item,
      ]);
      return;
    }
    const source = change.operation === 'CreateEventSourceMapping' ? change.sourceArn : change.mapping.sourceArn;
    let message = 'Added the event source mapping';
    if (change.operation === 'DeleteEventSourceMapping') {
      message = 'Requested deletion of the mapping';
    } else if (change.operation === 'UpdateEventSourceMapping') {
      message = change.enabled ? 'Requested enabling the mapping' : 'Requested disabling the mapping';
    }
    flash.show([
      {
        type: 'success',
        content: (
          <>
            {message} for <ValueText kind="address" value={source} none="the selected source" />.
          </>
        ),
      },
    ]);
  }

  const listFailure =
    sources.failure === undefined ? undefined : <ListFailure failure={sources.failure} connection={connection} />;
  return (
    <SpaceBetween size="m">
      {sources.items.length > 0 && listFailure}
      <Table
        ariaLabels={{
          tableLabel: 'Event sources',
          selectionGroupLabel: 'Event source selection',
          itemSelectionLabel: (_selection, { sourceArn, uuid }) => sourceArn ?? uuid,
        }}
        trackBy="uuid"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedId(detail.selectedItems[0]?.uuid)}
        columnDefinitions={narrow ? narrowColumns : columns}
        items={sources.items}
        loading={sources.loading}
        loadingText="Loading event sources"
        wrapLines
        empty={listFailure ?? <Box textAlign="center">No event sources</Box>}
        header={
          <Header
            variant="h2"
            actions={
              <div ref={toolbar} role="group" aria-labelledby={actionsLabel} tabIndex={-1}>
                <SpaceBetween size="xxs">
                  <Box fontSize="body-s" fontWeight="bold">
                    <span id={actionsLabel}>Event source mapping actions</span>
                  </Box>
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button
                      nativeButtonAttributes={{ ref: refreshButton }}
                      iconName="refresh"
                      ariaLabel="Refresh"
                      disabled={!refreshSupported}
                      loading={sources.refreshing}
                      loadingText="Refreshing event sources"
                      onClick={sources.refresh}
                    />
                    <Button
                      nativeButtonAttributes={{ ref: updateButton }}
                      disabled={!updating && !canUpdate}
                      loading={updating}
                      loadingText="Updating event source mapping"
                      onClick={() => {
                        if (selected !== undefined) {
                          void handleSubmit({
                            operation: 'UpdateEventSourceMapping',
                            mapping: selected,
                            enabled: toEnable,
                          });
                        }
                      }}
                    >
                      {toEnable ? 'Enable' : 'Disable'}
                    </Button>
                    <Button
                      ref={deleteButton}
                      disabled={!canDelete}
                      onClick={() => {
                        if (selected !== undefined) {
                          setDialog({ kind: 'delete', mapping: selected });
                        }
                      }}
                    >
                      Delete
                    </Button>
                    <Button
                      ref={addButton}
                      variant="primary"
                      disabled={!canAdd}
                      onClick={() => setDialog({ kind: 'add' })}
                    >
                      Add event source
                    </Button>
                  </SpaceBetween>
                </SpaceBetween>
              </div>
            }
          >
            Event sources
          </Header>
        }
      />
      {dialog !== undefined && (
        <MappingDialog
          dialog={dialog}
          name={name}
          pending={sources.pending !== undefined}
          initialDraft={createDraft}
          connection={connection}
          mappings={sources.items}
          onDismiss={() => {
            if (dialog.kind === 'add') {
              onCreateDraftChange(undefined);
            }
            closeDialog();
          }}
          onSubmit={(change, draft) => void handleSubmit(change, draft)}
        />
      )}
    </SpaceBetween>
  );
}
