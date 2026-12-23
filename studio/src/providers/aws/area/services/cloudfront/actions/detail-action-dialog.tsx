import type { RealtimeMetricsSubscriptionStatus } from '@aws-sdk/client-cloudfront';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, useRef, useState, type ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem, CodeAndMessage, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import type { FlashItem } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { checkCloudFrontTagRows, checkCloudFrontTagValue } from '../tag-fields/validation';
import {
  associateAlias,
  createMonitoring,
  deleteMonitoring,
  DETAIL_OPERATIONS,
  removeTag,
  saveTag,
  type DistributionTag,
} from './api';
import type { ChangedSection } from './queries';

export type DetailAction =
  | { kind: 'add-tag' }
  | { kind: 'edit-tag' | 'remove-tag'; tag: DistributionTag }
  | { kind: 'create-monitoring' | 'delete-monitoring' | 'associate-alias' };

const ACTIONS = {
  'add-tag': { heading: 'Add tag', submit: 'Save tag', operation: DETAIL_OPERATIONS.saveTag },
  'edit-tag': { heading: 'Edit tag', submit: 'Save tag', operation: DETAIL_OPERATIONS.saveTag },
  'remove-tag': { heading: 'Remove tag', submit: 'Remove tag', operation: DETAIL_OPERATIONS.removeTag },
  'create-monitoring': {
    heading: 'Create subscription',
    submit: 'Create subscription',
    operation: DETAIL_OPERATIONS.createMonitoring,
  },
  'delete-monitoring': {
    heading: 'Remove subscription',
    submit: 'Remove subscription',
    operation: DETAIL_OPERATIONS.deleteMonitoring,
  },
  'associate-alias': {
    heading: 'Associate alias',
    submit: 'Associate alias',
    operation: DETAIL_OPERATIONS.associateAlias,
  },
} as const;

const STATUSES = [
  { value: 'Enabled', label: 'Enabled', description: 'Sends Enabled as the real-time metrics subscription status.' },
  { value: 'Disabled', label: 'Disabled', description: 'Sends Disabled as the real-time metrics subscription status.' },
];

const TAG_CHARACTERS_HINT = 'Allowed characters are letters, numbers, spaces, and _ . : / = + - @.';

interface DetailActionDialogProps {
  action: DetailAction;
  id: string;
  arn: string | undefined;
  endpoint: string | undefined;
  tags: readonly DistributionTag[];
  onDismiss: () => void;
  onUnsupported: (operation: string) => void;
  onAccepted: (section: ChangedSection, message: ReactNode) => void;
}

function failureFeedback(failure: RequestFailure, heading: string, endpoint: string): FlashItem {
  const item = actionFailureItem(failure, failure.operation, endpoint);
  if (failure.kind === 'not-implemented') return item;

  let content: ReactNode;
  switch (failure.kind) {
    case 'other':
      content = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
      break;
    case 'access-denied':
      return { ...item, header: `Could not ${heading.toLowerCase()}.`, content: <>Access denied. {item.content}</> };
    case 'engine-did-not-answer':
      content = 'Reconnect to the engine and retry.';
      break;
    case 'emulator-did-not-answer':
      content = <>Start the local emulator and retry. {item.content}</>;
      break;
  }
  return {
    ...item,
    header: `Could not ${heading.toLowerCase()}.`,
    content: (
      <>
        {failure.operation} failed. {content}
      </>
    ),
  };
}

export function DetailActionDialog({
  action,
  id,
  arn,
  endpoint,
  tags,
  onDismiss,
  onUnsupported,
  onAccepted,
}: DetailActionDialogProps) {
  const { heading, submit, operation } = ACTIONS[action.kind];
  const formId = useId();
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const firstField = useRef<InputProps.Ref>(null);
  const valueField = useRef<InputProps.Ref>(null);
  const [announcement, announce] = useAnnouncer();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [key, setKey] = useState('tag' in action ? action.tag.key : '');
  const [value, setValue] = useState('tag' in action ? (action.tag.value ?? '') : '');
  const [alias, setAlias] = useState('');
  const [status, setStatus] = useState<RealtimeMetricsSubscriptionStatus | null>(null);
  const addingTag = action.kind === 'add-tag';
  const editingTag = action.kind === 'edit-tag';
  const addCheck = addingTag
    ? checkCloudFrontTagRows(
        [{ key, value }],
        tags.map((tag) => tag.key),
      )
    : undefined;
  const editCheck = editingTag ? checkCloudFrontTagValue(value) : undefined;
  const keyError = addCheck?.errors[0];
  const valueError = addCheck?.valueErrors[0] ?? editCheck?.error;
  const distribution = <NameText name={id} />;

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  async function run(
    origin: string,
    section: ChangedSection,
    message: ReactNode,
    request: (signal: AbortSignal) => Promise<void>,
  ) {
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFeedback(undefined);
    announce(action.kind === 'remove-tag' || action.kind === 'delete-monitoring' ? 'Deleting…' : 'Saving…');
    try {
      await request(signal);
      if (!signal.aborted) onAccepted(section, message);
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, operation);
      setFeedback(failureFeedback(failure, heading, origin));
      if (failure.kind === 'not-implemented') {
        setUnavailable(true);
        onUnsupported(operation);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) {
        setPending(false);
        announce('');
      }
    }
  }

  function handleSubmit() {
    if (endpoint === undefined || inFlight.current || unavailable) return;
    setSubmitted(true);
    switch (action.kind) {
      case 'add-tag':
      case 'edit-tag': {
        if (keyError !== undefined) firstField.current?.focus();
        else if (valueError !== undefined) valueField.current?.focus();
        const tag =
          action.kind === 'edit-tag' && editCheck !== undefined && editCheck.error === undefined
            ? { key: action.tag.key, value: editCheck.value }
            : addCheck?.tags[0];
        if (arn === undefined || tag === undefined || addCheck?.limitError !== undefined) return;
        void run(
          endpoint,
          'tags',
          <>
            Saved tag <NameText name={tag.key} />.
          </>,
          (signal) => saveTag(endpoint, arn, tag, signal),
        );
        break;
      }
      case 'remove-tag': {
        if (arn === undefined) return;
        const { key: selectedKey } = action.tag;
        void run(
          endpoint,
          'tags',
          <>
            Removed tag <NameText name={selectedKey} />.
          </>,
          (signal) => removeTag(endpoint, arn, selectedKey, signal),
        );
        break;
      }
      case 'create-monitoring':
        if (status === null) return;
        void run(endpoint, 'monitoring', <>Created monitoring subscription for {distribution}.</>, (signal) =>
          createMonitoring(endpoint, id, status, signal),
        );
        break;
      case 'delete-monitoring':
        void run(endpoint, 'monitoring', <>Removed monitoring subscription for {distribution}.</>, (signal) =>
          deleteMonitoring(endpoint, id, signal),
        );
        break;
      case 'associate-alias':
        if (alias.trim() === '') {
          firstField.current?.focus();
          return;
        }
        if (!confirming) {
          setConfirming(true);
          return;
        }
        void run(
          endpoint,
          'aliases',
          <>
            Associated <NameText name={alias} /> with distribution {distribution}.
          </>,
          (signal) => associateAlias(endpoint, id, alias, signal),
        );
        break;
    }
  }

  let body: ReactNode;
  switch (action.kind) {
    case 'add-tag':
    case 'edit-tag':
      body = (
        <SpaceBetween size="m">
          <FormField
            label="Key"
            constraintText={`1 to 128 characters. ${TAG_CHARACTERS_HINT} The “aws:” prefix is reserved, regardless of case.`}
            errorText={submitted ? keyError : undefined}
          >
            <Input
              ref={firstField}
              value={key}
              readOnly={pending || editingTag}
              onChange={({ detail }) => setKey(detail.value)}
            />
          </FormField>
          <FormField
            label="Value - optional"
            constraintText={`Up to 256 characters. ${TAG_CHARACTERS_HINT}`}
            errorText={submitted ? valueError : undefined}
          >
            <Input
              ref={valueField}
              value={value}
              readOnly={pending}
              onChange={({ detail }) => setValue(detail.value)}
            />
          </FormField>
          {submitted && addCheck?.limitError && <Alert type="error">{addCheck.limitError}</Alert>}
        </SpaceBetween>
      );
      break;
    case 'remove-tag':
      body = (
        <>
          Remove tag <NameText name={action.tag.key} /> from distribution {distribution} in your local emulator?
        </>
      );
      break;
    case 'create-monitoring':
      body = (
        <FormField
          label="Real-time metrics subscription status"
          errorText={submitted && status === null ? 'Choose a subscription status.' : undefined}
        >
          <RadioGroup
            items={STATUSES}
            value={status}
            readOnly={pending}
            onChange={({ detail }) => setStatus(detail.value === 'Enabled' ? 'Enabled' : 'Disabled')}
          />
        </FormField>
      );
      break;
    case 'delete-monitoring':
      body = <>Remove the monitoring subscription for {distribution} from your local emulator?</>;
      break;
    case 'associate-alias':
      body = confirming ? (
        <>
          Associate <NameText name={alias} /> with distribution {distribution} in your local emulator?
        </>
      ) : (
        <SpaceBetween size="m">
          <Box>Target distribution {distribution}</Box>
          <FormField label="Alias" errorText={submitted && alias.trim() === '' ? 'Enter an alias.' : undefined}>
            <Input ref={firstField} value={alias} onChange={({ detail }) => setAlias(detail.value)} />
          </FormField>
        </SpaceBetween>
      );
      break;
  }

  return (
    <AreaModal
      visible
      header={heading}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            {action.kind === 'associate-alias' && confirming && feedback !== undefined && !unavailable && (
              <Button
                onClick={() => {
                  setConfirming(false);
                }}
              >
                Edit alias
              </Button>
            )}
            <Button
              variant="primary"
              form={formId}
              formAction="submit"
              loading={pending}
              disabled={unavailable || endpoint === undefined}
            >
              {action.kind === 'associate-alias' && !confirming ? 'Continue' : submit}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit();
        }}
      >
        <SpaceBetween size="m">
          <Box>{body}</Box>
          {feedback !== undefined && (
            <Alert type={feedback.type} header={feedback.header}>
              {feedback.content}
            </Alert>
          )}
        </SpaceBetween>
        {announcement}
      </form>
    </AreaModal>
  );
}
