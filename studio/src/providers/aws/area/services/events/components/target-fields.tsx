import type { Target } from '@aws-sdk/client-eventbridge';
import AttributeEditor, { type AttributeEditorProps } from '@cloudscape-design/components/attribute-editor';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import { useQuery } from '@tanstack/react-query';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useEffectEvent, useId, useImperativeHandle, useRef, useState, type Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure } from '../../../components/failure-states';
import { useHeldChoice } from '../../../components/held-choice';
import { standardQueueChoices, type QueueChoice } from '../../../components/queue-topic-choices';
import { ValueText } from '../../../components/value-text';
import { failureOf, noEndpoint } from '../../../components/use-token-listing';
import {
  chooseTargetKind,
  chooseTargetResource,
  INPUT_PATHS_CONSTRAINT,
  isFifoTarget,
  isFifoTargetArn,
  MAX_INPUT_PATHS,
  setTargetQueueArn,
  TARGET_ID_CONSTRAINT,
  targetDraftFrom,
  validatePathRows,
  type InputPathRow,
  type TargetDraft,
  type TargetErrors,
  type TargetField,
  type TargetInputKind,
  type TargetKind,
} from '../target-form';
import { getTargetQueueArn, targetChoiceSource, TARGET_READS } from '../target-sources';

import { RoleField } from './role-field';

const KINDS = [
  {
    value: 'sqs',
    label: 'SQS queue',
    description: "The emulator delivers only when the queue's policy allows events.amazonaws.com to send messages.",
  },
  {
    value: 'sns',
    label: 'SNS topic',
    description: "The emulator delivers only when the topic's policy allows events.amazonaws.com to publish.",
  },
  {
    value: 'logs',
    label: 'CloudWatch Logs log group',
    description:
      'The emulator delivers only when a CloudWatch Logs resource policy allows events.amazonaws.com to create log streams and put log events. Each event is written to a log stream named after the rule.',
  },
  {
    value: 'lambda',
    label: 'Lambda function',
    description: 'EventBridge needs permission to invoke this function.',
  },
] satisfies (SelectProps.Option & { value: TargetKind })[];

const INPUT_KINDS = [
  { value: 'matched', label: 'Matched event', description: 'The whole event, as JSON.' },
  { value: 'constant', label: 'Constant', description: 'The same JSON text for every event.' },
  {
    value: 'path',
    label: 'Part of the event',
    description: 'The part of the event a JSON path names, such as $.detail.',
  },
  {
    value: 'transformed',
    label: 'Transformed',
    description: 'Text built from a template, with values of the event put in its placeholders.',
  },
] satisfies (SelectProps.Option & { value: TargetInputKind })[];

const RESOURCE_FIELDS: Record<
  TargetKind,
  { label: string; things: string; placeholder: string; description?: string; none?: string }
> = {
  sqs: { label: 'Queue', things: 'queues', placeholder: 'Choose a queue' },
  sns: { label: 'Topic', things: 'topics', placeholder: 'Choose a topic' },
  logs: { label: 'Log group', things: 'log groups', placeholder: 'Choose a log group' },
  lambda: {
    label: 'Function',
    things: 'functions',
    placeholder: 'Choose a function',
    description: "After saving, check EventBridge access on the rule's Targets table.",
    none: 'No functions found',
  },
};

function QueueArnRead({
  connection,
  url,
  onArn,
}: {
  connection: AreaConnection;
  url: string;
  onArn: (arn: string) => void;
}) {
  const endpoint = connection.engineOrigin;
  const readId = useId();
  const query = useQuery({
    queryKey: ['events', TARGET_READS.queueArn, endpoint, url, readId],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : getTargetQueueArn(endpoint, url, signal)),
    enabled: endpoint !== undefined,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const publish = useEffectEvent(onArn);
  useEffect(() => {
    if (query.data !== undefined && !query.isFetching) publish(query.data);
  }, [query.data, query.isFetching]);

  if (query.isFetching) return <StatusIndicator type="loading">Reading queue ARN</StatusIndicator>;
  if (!query.isError) return null;
  const failure = readFailureState(failureOf(query.error, TARGET_READS.queueArn), connection, 'queue ARN');
  return <ReadFailure state={failure} onRetry={() => void query.refetch()} />;
}

export interface TargetFieldsRef {
  focus: (field: TargetField) => void;
}

interface TargetFieldsProps {
  connection: AreaConnection;
  mode?: 'new' | 'edit';
  target?: Target;
  draft: TargetDraft;
  errors?: TargetErrors | undefined;
  disabled?: boolean | undefined;
  onChange: (update: (current: TargetDraft) => TargetDraft) => void;
  ref?: Ref<TargetFieldsRef> | undefined;
}

function queueChoice(queue: TargetDraft['deadLetter']): QueueChoice | undefined {
  return queue && { name: queue.label, arn: queue.arn };
}

export function TargetFields({
  connection,
  mode = 'new',
  target,
  draft,
  errors = {},
  disabled = false,
  onChange,
  ref,
}: TargetFieldsProps) {
  const id = useRef<InputProps.Ref>(null);
  const kind = useRef<SelectProps.Ref>(null);
  const resource = useRef<SelectProps.Ref>(null);
  const messageGroupId = useRef<InputProps.Ref>(null);
  const input = useRef<TextareaProps.Ref>(null);
  const path = useRef<InputProps.Ref>(null);
  const template = useRef<TextareaProps.Ref>(null);
  const deadLetter = useRef<SelectProps.Ref>(null);
  const retryAttempts = useRef<InputProps.Ref>(null);
  const eventAge = useRef<InputProps.Ref>(null);
  const role = useRef<SelectProps.Ref>(null);
  const pathInputs = useRef(new Map<string, InputProps.Ref>());
  const paths = useRef<AttributeEditorProps.Ref>(null);
  const nextPathKey = useRef(Math.max(-1, ...draft.paths.map(({ key }) => key)) + 1);
  const addedPathKey = useRef<number>(undefined);
  useEffect(() => {
    if (addedPathKey.current === undefined) return;
    const control = pathInputs.current.get(`${String(addedPathKey.current)}-name`);
    if (control === undefined) return;
    addedPathKey.current = undefined;
    control.focus();
  }, [draft.paths]);
  const read = mode === 'edit' ? target : undefined;
  const start = read && targetDraftFrom(read);
  const [expanded, setExpanded] = useState(
    () =>
      start !== undefined &&
      (start.deadLetter !== undefined ||
        start.retryAttempts !== '' ||
        start.eventAge !== '' ||
        start.role !== undefined),
  );
  const pendingFocus = useRef<'deadLetter' | 'retryAttempts' | 'eventAge' | 'role'>(undefined);
  const deliveryControls = { deadLetter, retryAttempts, eventAge, role };
  useEffect(() => {
    if (expanded && pendingFocus.current !== undefined) {
      const field = pendingFocus.current;
      pendingFocus.current = undefined;
      const controls = { deadLetter, retryAttempts, eventAge, role };
      controls[field].current?.focus();
    }
  }, [expanded]);

  const rowErrors = errors.paths === undefined ? [] : validatePathRows(draft);
  const selectedQueue = queueChoice(draft.deadLetter);
  const queueSource = useHeldChoice(
    standardQueueChoices(connection.engineOrigin),
    queueChoice(start?.deadLetter),
    selectedQueue,
    (a, b) => a.arn === b.arn,
  );

  function pathControl(row: InputPathRow, field: 'name' | 'path') {
    const key = `${String(row.key)}-${field}`;
    return (
      <Input
        ref={(control) => {
          if (control === null) pathInputs.current.delete(key);
          else pathInputs.current.set(key, control);
        }}
        value={row[field]}
        disabled={disabled}
        onChange={({ detail }) =>
          onChange((current) => ({
            ...current,
            paths: current.paths.map((item) => (item.key === row.key ? { ...item, [field]: detail.value } : item)),
          }))
        }
      />
    );
  }

  useImperativeHandle(ref, () => ({
    focus(field) {
      if (field === 'paths') {
        const currentErrors = validatePathRows(draft);
        const index = currentErrors.findIndex((row) => row.name !== undefined || row.path !== undefined);
        const row = draft.paths[index];
        if (row !== undefined) {
          const part = currentErrors[index]?.name !== undefined ? 'name' : 'path';
          pathInputs.current.get(`${String(row.key)}-${part}`)?.focus();
        } else {
          paths.current?.focusAddButton();
        }
        return;
      }
      if (
        !expanded &&
        (field === 'deadLetter' || field === 'retryAttempts' || field === 'eventAge' || field === 'role')
      ) {
        pendingFocus.current = field;
        setExpanded(true);
        return;
      }
      const controls = { id, kind, resource, messageGroupId, input, path, template, ...deliveryControls };
      controls[field].current?.focus();
    },
  }));

  const resourceField = draft.kind === undefined ? undefined : RESOURCE_FIELDS[draft.kind];
  const queueUrl = draft.kind === 'sqs' ? draft.resource?.value : undefined;

  return (
    <SpaceBetween size="m">
      {read !== undefined ? (
        <KeyValuePairs
          items={[
            { label: 'Target ID', value: <ValueText kind="name" value={read.Id} /> },
            { label: 'ARN', value: <ValueText kind="address" value={read.Arn} /> },
          ]}
        />
      ) : (
        <SpaceBetween size="m">
          <FormField label="Target ID" constraintText={TARGET_ID_CONSTRAINT} errorText={errors.id}>
            <Input
              ref={id}
              ariaRequired
              disabled={disabled}
              value={draft.id}
              onChange={({ detail }) => onChange((current) => ({ ...current, id: detail.value }))}
            />
          </FormField>
          <FormField label="Target kind" errorText={errors.kind}>
            <Select
              ref={kind}
              ariaRequired
              disabled={disabled}
              options={KINDS}
              selectedOption={KINDS.find((option) => option.value === draft.kind) ?? null}
              placeholder="Choose a target kind"
              onChange={({ detail }) => {
                const next = KINDS.find((option) => option.value === detail.selectedOption.value);
                if (next) onChange((current) => chooseTargetKind(current, next.value));
              }}
            />
          </FormField>
          {draft.kind !== undefined && resourceField !== undefined && (
            <SpaceBetween size="xs">
              <div inert={disabled}>
                <FormField
                  label={resourceField.label}
                  description={resourceField.description}
                  errorText={errors.resource}
                >
                  <ChoiceSelect
                    key={draft.kind}
                    selectRef={resource}
                    source={targetChoiceSource(draft.kind, connection.engineOrigin)}
                    connection={connection}
                    things={resourceField.things}
                    placeholder={resourceField.placeholder}
                    none={resourceField.none}
                    value={draft.resource}
                    onChange={(choice) => onChange((current) => chooseTargetResource(current, choice))}
                  />
                </FormField>
              </div>
              {queueUrl !== undefined && (
                <QueueArnRead
                  key={queueUrl}
                  url={queueUrl}
                  connection={connection}
                  onArn={(arn) => onChange((current) => setTargetQueueArn(current, queueUrl, arn))}
                />
              )}
            </SpaceBetween>
          )}
        </SpaceBetween>
      )}
      {(read === undefined ? isFifoTarget(draft) : isFifoTargetArn(read)) && (
        <FormField label="Message group ID" description="Required for a FIFO queue." errorText={errors.messageGroupId}>
          <Input
            ref={messageGroupId}
            ariaRequired
            disabled={disabled}
            value={draft.messageGroupId}
            onChange={({ detail }) => onChange((current) => ({ ...current, messageGroupId: detail.value }))}
          />
        </FormField>
      )}
      <FormField label="What the target receives">
        <Select
          disabled={disabled}
          options={INPUT_KINDS}
          selectedOption={INPUT_KINDS.find((option) => option.value === draft.inputKind) ?? null}
          onChange={({ detail }) => {
            const next = INPUT_KINDS.find((option) => option.value === detail.selectedOption.value);
            if (next) onChange((current) => ({ ...current, inputKind: next.value }));
          }}
        />
      </FormField>
      {draft.inputKind === 'constant' && (
        <FormField label="JSON text" constraintText="Up to 8192 characters." errorText={errors.input}>
          <Textarea
            ref={input}
            disabled={disabled}
            value={draft.input}
            onChange={({ detail }) => onChange((current) => ({ ...current, input: detail.value }))}
          />
        </FormField>
      )}
      {draft.inputKind === 'path' && (
        <FormField label="JSON path" constraintText="Up to 256 characters." errorText={errors.path}>
          <Input
            ref={path}
            ariaRequired
            disabled={disabled}
            value={draft.path}
            onChange={({ detail }) => onChange((current) => ({ ...current, path: detail.value }))}
          />
        </FormField>
      )}
      {draft.inputKind === 'transformed' && (
        <>
          <FormField
            label="Input paths"
            constraintText={INPUT_PATHS_CONSTRAINT}
            errorText={draft.paths.length > MAX_INPUT_PATHS ? errors.paths : undefined}
          >
            <AttributeEditor
              ref={paths}
              items={draft.paths}
              addButtonText="Add input path"
              removeButtonText="Remove"
              removeButtonAriaLabel={(row) => {
                const name = row.name.trim();
                return name ? `Remove input path ${name}` : `Remove input path row ${draft.paths.indexOf(row) + 1}`;
              }}
              disableAddButton={disabled || draft.paths.length >= MAX_INPUT_PATHS}
              isItemRemovable={() => !disabled}
              onAddButtonClick={() => {
                const key = nextPathKey.current++;
                addedPathKey.current = key;
                onChange((current) => ({ ...current, paths: [...current.paths, { key, name: '', path: '' }] }));
              }}
              onRemoveButtonClick={({ detail }) =>
                onChange((current) => ({
                  ...current,
                  paths: current.paths.filter((_, index) => index !== detail.itemIndex),
                }))
              }
              definition={[
                {
                  label: 'Name',
                  control: (row) => pathControl(row, 'name'),
                  errorText: (_, index) => rowErrors[index]?.name,
                },
                {
                  label: 'JSON path',
                  control: (row) => pathControl(row, 'path'),
                  errorText: (_, index) => rowErrors[index]?.path,
                },
              ]}
            />
          </FormField>
          <FormField
            label="Input template"
            description="Use a row’s name in angle brackets as a placeholder. Enter JSON with placeholders as values."
            constraintText="1 to 8192 characters."
            errorText={errors.template}
          >
            <Textarea
              ref={template}
              ariaRequired
              disabled={disabled}
              value={draft.template}
              onChange={({ detail }) => onChange((current) => ({ ...current, template: detail.value }))}
            />
          </FormField>
        </>
      )}
      <ExpandableSection
        headerText="Delivery settings"
        expanded={expanded}
        onChange={({ detail }) => setExpanded(detail.expanded)}
      >
        {expanded && (
          <SpaceBetween size="m">
            <FormField
              label="Dead-letter queue"
              description={
                selectedQueue &&
                'Events the emulator cannot deliver to the target are sent to this queue, with the reason in its message attributes.'
              }
              errorText={errors.deadLetter}
            >
              <div inert={disabled}>
                <ChoiceSelect
                  source={queueSource}
                  connection={connection}
                  things="queues"
                  triggerVariant="option"
                  fixed="None"
                  fixedDescription="The target has no dead-letter queue."
                  value={selectedQueue}
                  selectRef={deadLetter}
                  onChange={(queue) =>
                    onChange((current) => ({
                      ...current,
                      deadLetter: queue && { arn: queue.arn, label: queue.name },
                    }))
                  }
                />
              </div>
            </FormField>
            <FormField
              label="Maximum retry attempts"
              description="The emulator stores the retry values. What it does with them was not observed."
              constraintText="Optional. 0 to 185."
              errorText={errors.retryAttempts}
            >
              <Input
                ref={retryAttempts}
                disabled={disabled}
                inputMode="numeric"
                value={draft.retryAttempts}
                onChange={({ detail }) => onChange((current) => ({ ...current, retryAttempts: detail.value }))}
              />
            </FormField>
            <FormField
              label="Maximum event age (seconds)"
              constraintText="Optional. 60 to 86400."
              errorText={errors.eventAge}
            >
              <Input
                ref={eventAge}
                disabled={disabled}
                inputMode="numeric"
                value={draft.eventAge}
                onChange={({ detail }) => onChange((current) => ({ ...current, eventAge: detail.value }))}
              />
            </FormField>
            <RoleField
              connection={connection}
              start={start?.role}
              value={draft.role}
              disabled={disabled}
              noneDescription="The target has no role."
              selectRef={role}
              onChange={(value) => onChange((current) => ({ ...current, role: value }))}
            />
          </SpaceBetween>
        )}
      </ExpandableSection>
    </SpaceBetween>
  );
}
