import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import Toggle from '@cloudscape-design/components/toggle';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { DocumentField } from '../../../components/document-field';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, ReadFailure, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { GET_LIFECYCLE_POLICY, PUT_LIFECYCLE_POLICY, START_LIFECYCLE_POLICY_PREVIEW } from '../lifecycle-api';
import { isRepositoryName, REPOSITORIES_PATH, repositoryName, repositoryPath } from '../paths';
import { GET_REPOSITORY_POLICY, SET_REPOSITORY_POLICY } from '../policy-api';
import {
  useLifecyclePolicy,
  usePutLifecyclePolicy,
  useRepositoryPolicy,
  useSetRepositoryPolicy,
  useStartLifecyclePolicyPreview,
} from '../policy-queries';
import {
  checkLifecyclePolicy,
  checkRepositoryPolicy,
  EXAMPLE_LIFECYCLE_POLICY,
  EXAMPLE_REPOSITORY_POLICY,
  layOutLifecyclePolicy,
} from '../policy-text';
import { useRepository } from '../queries';
import { DESCRIBE_REPOSITORIES } from '../repositories-api';
import { LifecyclePreview } from './lifecycle-preview';

const POLICIES = {
  repository: {
    title: 'Edit repository policy',
    thing: 'repository policy',
    label: 'Policy document',
    constraint: 'Up to 10,240 characters. A JSON policy document.',
    example: EXAMPLE_REPOSITORY_POLICY,
    check: checkRepositoryPolicy,
    readOperation: GET_REPOSITORY_POLICY,
    saveOperation: SET_REPOSITORY_POLICY,
    saved: 'Repository policy of',
  },
  lifecycle: {
    title: 'Edit lifecycle policy',
    thing: 'lifecycle policy',
    label: 'Lifecycle policy document',
    constraint: '100 to 30,720 characters. A JSON document with a list of rules.',
    example: EXAMPLE_LIFECYCLE_POLICY,
    check: checkLifecyclePolicy,
    readOperation: GET_LIFECYCLE_POLICY,
    saveOperation: PUT_LIFECYCLE_POLICY,
    saved: 'Lifecycle policy of',
  },
};

type PolicyKind = keyof typeof POLICIES;
type Action = 'save' | 'preview';

export function PolicyDocumentPage({ kind, connection }: { kind: PolicyKind; connection: AreaConnection }) {
  useShowsResources('repositories');
  const [query] = useSearchParams();
  const name = repositoryName(query);
  return (
    <PolicyEditor
      key={JSON.stringify([kind, connection.engineOrigin, name])}
      kind={kind}
      connection={connection}
      name={name}
    />
  );
}

function PolicyEditor({ kind, connection, name }: { kind: PolicyKind; connection: AreaConnection; name: string }) {
  const endpoint = connection.engineOrigin;
  const policy = POLICIES[kind];
  const follow = useFollow();
  const validName = isRepositoryName(name);
  const repository = useRepository(endpoint, name);
  const found = repository.data?.kind === 'found';
  const [initial, setInitial] = useState<string>();
  const [started, setStarted] = useState(0);

  // The policy read initializes this visit's draft. Release its query once
  // initialized so a save refreshes the detail page without rereading the editor.
  const readEndpoint = found && initial === undefined ? endpoint : undefined;
  const repositoryPolicy = useRepositoryPolicy(kind === 'repository' ? readEndpoint : undefined, name);
  const lifecyclePolicy = useLifecyclePolicy(kind === 'lifecycle' ? readEndpoint : undefined, name);
  const read = kind === 'repository' ? repositoryPolicy : lifecyclePolicy;
  if (initial === undefined && read.isSuccess && !read.isFetching) {
    const text = read.data.kind === 'set' ? (read.data.text ?? '') : '';
    setInitial(kind === 'lifecycle' ? layOutLifecyclePolicy(text) : text);
  }

  let content;
  if (!validName || repository.data?.kind === 'not-found') {
    content = (
      <Container>
        <SpaceBetween size="xs">
          <Box variant="h2">Repository not found</Box>
          <Link href={REPOSITORIES_PATH} onFollow={follow}>
            Go to Repositories
          </Link>
        </SpaceBetween>
      </Container>
    );
  } else if (repository.isError || read.isError) {
    const failed = repository.isError ? repository : read;
    const operation = repository.isError ? DESCRIBE_REPOSITORIES : policy.readOperation;
    const thing = repository.isError ? 'repository' : policy.thing;
    content = (
      <Container>
        <ReadFailure
          state={readFailureState(failureOf(failed.error, operation), connection, thing)}
          onRetry={() => void failed.refetch()}
        />
      </Container>
    );
  } else if (endpoint !== undefined && found && initial !== undefined) {
    content = (
      <PolicyDocumentForm
        kind={kind}
        name={name}
        endpoint={endpoint}
        initial={initial}
        onPreviewStarted={() => setStarted((count) => count + 1)}
      />
    );
  } else {
    content = (
      <Container>
        <StatusIndicator type="loading">{found ? `Loading ${policy.thing}` : 'Loading repository'}</StatusIndicator>
      </Container>
    );
  }

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={validName ? <ValueText kind="name" value={name} /> : undefined}>
        {policy.title}
      </Header>
      {content}
      {kind === 'lifecycle' && found && (
        <LifecyclePreview
          endpoint={endpoint}
          connection={connection}
          name={name}
          started={started}
          showDraftNotice={started > 0}
        />
      )}
    </SpaceBetween>
  );
}

function PolicyDocumentForm({
  kind,
  name,
  endpoint,
  initial,
  onPreviewStarted,
}: {
  kind: PolicyKind;
  name: string;
  endpoint: string;
  initial: string;
  onPreviewStarted: () => void;
}) {
  const policy = POLICIES[kind];
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const setPolicy = useSetRepositoryPolicy(endpoint, name);
  const putPolicy = usePutLifecyclePolicy(endpoint, name);
  const startPreview = useStartLifecyclePolicyPreview(endpoint, name);
  const back = repositoryPath(name);

  const [text, setText] = useState(initial);
  const [force, setForce] = useState(false);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState<Action>();
  const [unsupported, setUnsupported] = useState<Record<Action, boolean>>({ save: false, preview: false });
  const inFlight = useRef(false);
  const exampleDescription = useId();
  const previewDescription = useId();
  const textarea = useRef<TextareaProps.Ref>(null);
  const cancel = useRef<ButtonProps.Ref>(null);
  const restoreCancelFocus = useRef(false);
  const changed = text !== initial || force;
  const busy = pending !== undefined;
  const error = tried ? policy.check(text) : undefined;

  useEffect(() => {
    if (!asking && restoreCancelFocus.current) {
      restoreCancelFocus.current = false;
      cancel.current?.focus();
    }
  }, [asking]);

  function handleCancel() {
    if (changed) setAsking(true);
    else void navigate(back);
  }

  function handleDiscardAnswer(answer: DiscardAnswer) {
    if (answer === 'discard') void navigate(back);
    else restoreCancelFocus.current = true;
    setAsking(false);
  }

  async function run(action: Action) {
    if (inFlight.current || unsupported[action]) return;
    setTried(true);
    if (policy.check(text) !== undefined) {
      textarea.current?.focus();
      return;
    }
    if (action === 'save' && !changed) {
      flash.show([{ type: 'info', content: 'Nothing was changed.' }]);
      return;
    }

    const operation = action === 'preview' ? START_LIFECYCLE_POLICY_PREVIEW : policy.saveOperation;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(action);
    try {
      if (action === 'preview') {
        await startPreview.mutateAsync(text);
        if (signal.aborted) return;
        onPreviewStarted();
        flash.show([
          {
            type: 'success',
            content: (
              <>
                Preview of <ValueText kind="name" value={name} /> started.
              </>
            ),
          },
        ]);
      } else {
        if (kind === 'repository') await setPolicy.mutateAsync({ text, force });
        else await putPolicy.mutateAsync(text);
        if (signal.aborted) return;
        flash.handOver(back, [
          {
            type: 'success',
            content: (
              <>
                {policy.saved} <ValueText kind="name" value={name} /> saved.
              </>
            ),
          },
        ]);
      }
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, operation);
      if (failure.kind === 'not-implemented') setUnsupported((previous) => ({ ...previous, [action]: true }));
      flash.show([actionFailureItem(failure, operation, endpoint)]);
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(undefined);
      }
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run('save');
        }}
        noValidate
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancel} variant="link" formAction="none" disabled={busy} onClick={handleCancel}>
                Cancel
              </Button>
              {kind === 'lifecycle' && (
                <Button
                  formAction="none"
                  ariaDescribedby={previewDescription}
                  loading={pending === 'preview'}
                  loadingText="Starting preview"
                  disabled={busy || unsupported.preview}
                  disabledReason={
                    unsupported.preview
                      ? `${START_LIFECYCLE_POLICY_PREVIEW} is not implemented by the emulator.`
                      : undefined
                  }
                  onClick={() => void run('preview')}
                >
                  Preview
                </Button>
              )}
              <Button
                variant="primary"
                loading={pending === 'save'}
                loadingText="Saving changes"
                disabled={busy || unsupported.save}
                disabledReason={
                  unsupported.save ? `${policy.saveOperation} is not implemented by the emulator.` : undefined
                }
              >
                Save changes
              </Button>
            </SpaceBetween>
          }
        >
          <Container>
            <SpaceBetween size="l">
              <DocumentField
                label={policy.label}
                description={policy.constraint}
                errorText={error}
                value={text}
                onChange={setText}
                disabled={busy}
                rows={14}
                textareaRef={textarea}
              />
              {text === '' && (
                <SpaceBetween size="xxs">
                  <Button
                    formAction="none"
                    onClick={() => setText(policy.example)}
                    disabled={busy}
                    ariaDescribedby={exampleDescription}
                  >
                    Use example
                  </Button>
                  <Box variant="small" id={exampleDescription}>
                    An example the emulator accepts.
                  </Box>
                </SpaceBetween>
              )}
              {kind === 'repository' ? (
                <Toggle
                  checked={force}
                  disabled={busy}
                  onChange={({ detail }) => setForce(detail.checked)}
                  description="Sent as force. Without it, the emulator refuses a policy that would deny setting the repository policy again. Delete repository policy still removes such a policy."
                >
                  Allow a policy that blocks later changes
                </Toggle>
              ) : (
                <Box variant="small" id={previewDescription}>
                  Preview evaluates the document in this field.
                </Box>
              )}
            </SpaceBetween>
          </Container>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </>
  );
}
