import type { ParameterMetadata } from '@aws-sdk/client-ssm';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { targetOf } from '../../../../../../lib/engine/engine-client';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, ReadFailure, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import type { TagsFieldRef } from '../../../components/tags-field';
import { useFollow } from '../../../components/use-follow';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { checkTagRows } from '../../../lib/tag-rows';
import { DESCRIBE_PARAMETERS, findParameter } from '../api';
import {
  createInput,
  editInput,
  initialDraft,
  nameRefused,
  policyObjects,
  startKeyOf,
  takesPolicies,
  valueLimit,
  type KeyPick,
  type ParameterDraft,
} from '../components/form/parameter-draft';
import { NAME_CONSTRAINT, ParameterFields, type ParameterErrors } from '../components/form/parameter-fields';
import { useStartKey } from '../components/form/start-key';
import { GET_PARAMETER, getParameterValue, PUT_PARAMETER, putParameter } from '../form-api';
import { PARAMETER_STORE_PATH, parameterName, parameterPath } from '../paths';
import { useParameterMetadata, useParameterValue, useRefreshParameterSave, useUnsupportedOperation } from '../queries';

function MissingParameter({ name }: { name: string }) {
  const follow = useFollow();
  return (
    <Container>
      <SpaceBetween size="xs">
        <Box variant="p">
          {name ? (
            <>
              Parameter <ValueText kind="name" value={name} /> was not found.
            </>
          ) : (
            'No parameter name was provided.'
          )}
        </Box>
        <Link href={PARAMETER_STORE_PATH} onFollow={follow}>
          Back to Parameter Store
        </Link>
      </SpaceBetween>
    </Container>
  );
}

const TAG_RULES = { awsPrefix: true } as const;

function validate(draft: ParameterDraft, editing: boolean) {
  const errors: ParameterErrors = {};
  let policies: string | undefined;
  if (!editing) {
    if (draft.name.trim() === '') errors.name = 'Enter a parameter name.';
    else if (nameRefused(draft.name)) errors.name = NAME_CONSTRAINT;
  }
  if (!editing && draft.type === 'String' && draft.dataType === 'aws:ec2:image') {
    if (draft.image === undefined) errors.image = 'Choose an image.';
  } else if (draft.value === '' && !editing) {
    // An edit may leave "New value" empty: the save then sends the value the emulator holds.
    errors.value = 'Enter a parameter value.';
  } else if ([...draft.value].length > valueLimit(draft.tier)) {
    errors.value = `Up to ${String(valueLimit(draft.tier))} characters.`;
  }
  if (takesPolicies(draft.tier) && draft.policies.trim() !== '') {
    try {
      policies = policyObjects(draft.policies);
    } catch {
      errors.policies = 'Enter a JSON array of policy objects.';
    }
  }
  return { errors, policies };
}

function ParameterForm({
  connection,
  name,
  metadata,
  awaitingMetadata = false,
  onPreflight,
}: {
  connection: AreaConnection;
  name: string;
  metadata?: ParameterMetadata | undefined;
  awaitingMetadata?: boolean;
  onPreflight?: (metadata: ParameterMetadata) => void;
}) {
  const editing = metadata !== undefined;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const refresh = useRefreshParameterSave(connection);
  const writes = useUnsupportedOperation(connection, PUT_PARAMETER);
  const reads = useUnsupportedOperation(connection, DESCRIBE_PARAMETERS);
  const initial = useMemo(() => initialDraft(name, metadata), [name, metadata]);
  const [changes, setChanges] = useState<Partial<ParameterDraft>>({});
  const draft = { ...initial, ...changes };
  // The key an edit starts on, found in the emulator's keys; a pick of the developer's replaces it.
  const reportedKey = startKeyOf(metadata);
  const startKey = useStartKey(connection.engineOrigin, reportedKey);
  const [keyPick, setKeyPick] = useState<KeyPick>();
  const keyChoice = keyPick === undefined ? startKey?.choice : keyPick.choice;
  const imageRef = useRef<SelectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const [submitted, setSubmitted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pendingRequest, setPending] = useState<AbortController>();
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const request = useRef<AbortController | null>(null);
  const connected = connection.result?.kind === 'connected';
  const endpoint = connection.engineOrigin;
  const pending = connected && pendingRequest !== undefined && !pendingRequest.signal.aborted;

  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [connected, endpoint],
  );

  const present = useParameterValue(connection, name, editing && metadata.Type !== 'SecureString');
  const { errors, policies } = validate(draft, editing);
  const tagCheck = checkTagRows(draft.tags, undefined, TAG_RULES);
  const invalid = Object.keys(errors).length > 0 || tagCheck.firstInvalid !== undefined;
  const cancelPath = editing ? parameterPath(name) : PARAMETER_STORE_PATH;
  const blocked = writes.failure ?? (editing ? reads.failure : undefined);
  // An edit with nothing changed writes nothing: it would only make a new version.
  const changed = Object.keys(changes).length > 0 || keyPick !== undefined || draft.value !== '';
  const saveDisabled =
    !connected ||
    endpoint === undefined ||
    awaitingMetadata ||
    pending ||
    blocked !== undefined ||
    (editing && !changed);
  const reason = writes.failure ?? failure;
  const feedback = reason === undefined ? undefined : actionFailureItem(reason, 'Saving the parameter', endpoint);

  const handleKeyChange = (choice: KmsKeyChoice | undefined) => {
    setKeyPick(choice?.arn === startKey?.choice.arn ? undefined : { choice });
  };

  const handleChange = <Field extends keyof ParameterDraft>(field: Field, value: ParameterDraft[Field]) => {
    setChanges((previous) => {
      if (value !== initial[field]) return { ...previous, [field]: value };
      const { [field]: oldValue, ...remaining } = previous;
      return oldValue === undefined ? previous : remaining;
    });
  };

  const handleCancel = () => {
    if (Object.keys(changes).length > 0 || keyPick !== undefined) setAsking(true);
    else void navigate(cancelPath);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saveDisabled || endpoint === undefined || request.current !== null || missing) return;
    if (invalid) {
      const form = event.currentTarget;
      // Commit the inline errors before focusing so the input already describes the error.
      flushSync(() => setSubmitted(true));
      if (errors.name === undefined && errors.image !== undefined) {
        imageRef.current?.focus();
        return;
      }
      const first = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        'input[aria-invalid="true"], textarea[aria-invalid="true"]',
      );
      if (first === null) {
        if (tagCheck.firstInvalid !== undefined) tagsRef.current?.focusKey(tagCheck.firstInvalid);
        return;
      }
      first.scrollIntoView?.({ block: 'center' });
      first.focus({ preventScroll: true });
      return;
    }
    setSubmitted(true);

    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setPending(controller);
    setFailure(undefined);
    let operation = editing ? DESCRIBE_PARAMETERS : PUT_PARAMETER;
    let saved = false;
    try {
      let input;
      if (editing) {
        const current = await findParameter(endpoint, name, signal);
        signal.throwIfAborted();
        if (current === null) {
          setMissing(true);
          return;
        }
        onPreflight?.(current);
        input = editInput(name, draft.value, changes, keyPick, policies);
      } else {
        input = createInput(draft, keyChoice, policies, tagCheck.tags);
      }
      if (editing && draft.value === '') {
        // Read at the save, so a value changed elsewhere meanwhile is the one kept; it stays in this request only.
        operation = GET_PARAMETER;
        const present = await getParameterValue(endpoint, name, signal);
        signal.throwIfAborted();
        if (present === undefined) throw new Error('The emulator gave no value for the parameter.');
        input = { ...input, Value: present };
      }
      operation = PUT_PARAMETER;
      await putParameter(endpoint, input, signal);
      signal.throwIfAborted();
      saved = true;
      refresh(draft.name, editing);
      flash.handOver(parameterPath(draft.name), [
        {
          type: 'success',
          content: (
            <>
              Parameter <ValueText kind="name" value={draft.name} /> {editing ? 'updated' : 'created'}.
            </>
          ),
        },
      ]);
    } catch (cause) {
      if (signal.aborted) return;
      const rejection = failureOf(cause, operation);
      if (rejection.kind === 'not-implemented' && operation !== GET_PARAMETER) {
        if (operation === PUT_PARAMETER) writes.markUnsupported(rejection);
        else reads.markUnsupported(rejection);
      } else {
        setFailure(rejection);
      }
    } finally {
      if (!saved && request.current === controller) {
        request.current = null;
        setPending(undefined);
      }
    }
  };

  if (missing) return <MissingParameter name={name} />;
  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} disabled={saveDisabled}>
                {editing ? 'Save changes' : 'Create parameter'}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <ParameterFields
              metadata={metadata}
              draft={draft}
              errors={submitted ? errors : {}}
              tagErrors={submitted ? tagCheck.errors : undefined}
              disabled={pending}
              connection={connection}
              presentValue={present}
              keyChoice={keyChoice}
              startKey={startKey}
              imageRef={imageRef}
              tagsRef={tagsRef}
              onChange={handleChange}
              onKeyChange={handleKeyChange}
            />
            {feedback !== undefined && (
              <Alert type={reason?.kind === 'not-implemented' ? 'info' : 'error'} header={feedback.header}>
                {feedback.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={asking}
        onAnswer={(answer) => {
          setAsking(false);
          if (answer === 'discard') void navigate(cancelPath);
        }}
      />
    </>
  );
}

function EditParameter({ name, connection }: { name: string; connection: AreaConnection }) {
  const { metadata, metadataUpdatedAt, failure, loading, refresh, rememberFailure } = useParameterMetadata(
    connection,
    name,
  );
  const [snapshot, setSnapshot] = useState<{
    read: ParameterMetadata;
    updatedAt: number;
    current: ParameterMetadata;
  }>();
  if (metadata && !loading && (snapshot?.read !== metadata || snapshot.updatedAt !== metadataUpdatedAt)) {
    setSnapshot({ read: metadata, updatedAt: metadataUpdatedAt, current: metadata });
  }
  useEffect(() => {
    if (failure?.kind === 'not-implemented') rememberFailure(failure);
  }, [failure, rememberFailure]);

  let readStatus;
  if (failure !== undefined) {
    const state = readFailureState(failure, connection, 'parameter');
    readStatus = (
      <Container>
        {failure.kind === 'not-implemented' ? (
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
              <Box variant="p">{state.detail}</Box>
              <Button disabled>Retry</Button>
            </SpaceBetween>
          </Box>
        ) : (
          <ReadFailure state={state} onRetry={refresh} />
        )}
      </Container>
    );
  } else if (loading) {
    readStatus = <StatusIndicator type="loading">Loading parameter…</StatusIndicator>;
  }

  if (snapshot && (metadata || readStatus !== undefined)) {
    return (
      <>
        {readStatus}
        <ParameterForm
          connection={connection}
          name={name}
          metadata={snapshot.current}
          awaitingMetadata={!metadata || loading}
          onPreflight={(current) => setSnapshot((previous) => previous && { ...previous, current })}
        />
      </>
    );
  }
  return readStatus ?? <MissingParameter name={name} />;
}

export function CreateParameterPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('parameters');
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Create parameter</Header>
      <ParameterForm connection={connection} name="" />
    </SpaceBetween>
  );
}

export function EditParameterPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('parameters');
  const [query] = useSearchParams();
  const name = parameterName(query);
  const { engineOrigin, result } = connection;
  const reportedTarget =
    result?.kind === 'connected' || result?.kind === 'emulator-unreachable'
      ? JSON.stringify([targetOf(result), result.emulator.endpoint])
      : undefined;
  const [scope, setScope] = useState({ engineOrigin, target: reportedTarget });
  // An unreachable engine cannot identify its target. Keep the last reported identity for this origin.
  if (scope.engineOrigin !== engineOrigin || (reportedTarget !== undefined && scope.target !== reportedTarget)) {
    setScope({ engineOrigin, target: reportedTarget });
  }
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Edit parameter</Header>
      <EditParameter
        key={JSON.stringify([name, scope.engineOrigin, scope.target])}
        connection={connection}
        name={name}
      />
    </SpaceBetween>
  );
}
