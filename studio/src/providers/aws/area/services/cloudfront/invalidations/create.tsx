import AttributeEditor, { type AttributeEditorProps } from '@cloudscape-design/components/attribute-editor';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { invalidationPath, invalidationsPath } from '../paths';
import { useDistribution } from '../queries';
import { createInvalidation, INVALIDATION_OPERATIONS } from './api';
import { BatchHeader, ParentReadState, SpecializedDistributionNotice } from './batch-layout';
import { useRetireInvalidationReads } from './queries';

const PATH_CONSTRAINT = 'Start each path with / and use no spaces.';
const REQUIRED_PATH = 'Enter at least one path.';
const WILDCARD_GUIDANCE = 'Use * as a wildcard. /assets/* matches paths under /assets/, and /* matches all paths.';
const CREATE = INVALIDATION_OPERATIONS.create;

function pathError(value: string) {
  if (value === '') return 'Enter a path.';
  if (!value.startsWith('/') || /\s/u.test(value)) return PATH_CONSTRAINT;
  return undefined;
}

function writeFeedback(failure: RequestFailure, endpoint: string) {
  const item = actionFailureItem(failure, CREATE, endpoint);
  if (failure.kind === 'not-implemented') return item;
  return {
    ...item,
    header: 'Could not create invalidation.',
    content: (
      <>
        {failure.kind === 'other' ? (
          <>
            {CREATE} failed. <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
          </>
        ) : (
          <>
            {item.header}. {item.content}
          </>
        )}
        {failure.kind === 'engine-did-not-answer' && <div>{CREATE} failed. Reconnect to the engine and retry.</div>}
        {failure.kind === 'emulator-did-not-answer' && <div>{CREATE} failed. Start the local emulator and retry.</div>}
      </>
    ),
  };
}

function CreateView({ id, connection }: { id: string; connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const parent = useDistribution(endpoint, id);
  const writable = parent.value?.found && parent.value.standard;
  const returnTo = invalidationsPath(id);
  const navigate = useNavigate();
  const follow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const retireReads = useRetireInvalidationReads();
  const [announcement, announce] = useAnnouncer();
  const [paths, setPaths] = useState(['']);
  const [checked, setChecked] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ index: number; reveal?: boolean }>();
  const [discard, setDiscard] = useState(false);
  const [pending, setPending] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const editor = useRef<AttributeEditorProps.Ref>(null);
  const inFlight = useRef(false);
  const retireFailure = useRef<() => void>(undefined);
  const submission = useRef<{ content: string; reference: string }>(undefined);
  const dirty = paths.length !== 1 || paths[0] !== '';
  const errors = paths.map(pathError);
  const firstInvalid = errors.findIndex(Boolean);
  const errorCount = paths.length === 0 ? 1 : errors.filter(Boolean).length;
  const firstField = firstInvalid === -1 ? 'Paths' : `Path ${firstInvalid + 1}`;
  const countText = errorCount === 1 ? '1 field needs attention.' : `${errorCount} fields need attention.`;
  const validationSummary = errorCount > 0 ? `${countText} First: ${firstField}.` : undefined;

  useLayoutEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.index === -1) {
      editor.current?.focusAddButton();
      return;
    }
    const input = form.current?.elements.namedItem(`path-${focusRequest.index}`);
    if (input instanceof HTMLInputElement) {
      input.focus({ preventScroll: focusRequest.reveal === true });
      if (focusRequest.reveal) input.scrollIntoView?.({ block: 'center' });
    }
  }, [focusRequest]);

  function leave() {
    void navigate(returnTo);
  }

  function handleCancel() {
    if (dirty) setDiscard(true);
    else leave();
  }

  function handleRemovePath(index: number) {
    const remaining = paths.filter((_, at) => at !== index);
    setPaths(remaining);
    setFocusRequest({ index: Math.min(index, remaining.length - 1) });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!writable || endpoint === undefined || inFlight.current || discard || unsupported) return;
    setChecked(true);
    if (validationSummary) {
      announce(validationSummary);
      setFocusRequest({ index: firstInvalid, reveal: true });
      return;
    }
    const content = JSON.stringify(paths);
    if (submission.current?.content !== content) {
      submission.current = { content, reference: crypto.randomUUID() };
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    retireFailure.current?.();
    announce('Saving…');
    try {
      const { id: batch } = await createInvalidation(endpoint, id, submission.current.reference, paths, signal);
      if (signal.aborted) return;
      retireReads(id, batch);
      flash.handOver(invalidationPath(id, batch), [
        {
          type: 'success',
          content: (
            <>
              Submitted invalidation <NameText name={batch} /> for <NameText name={id} />.
            </>
          ),
        },
      ]);
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, CREATE);
      if (failure.kind === 'not-implemented') setUnsupported(true);
      flash.show([writeFeedback(failure, endpoint)], (retire) => {
        retireFailure.current = retire;
      });
    } finally {
      inFlight.current = false;
      if (!signal.aborted) {
        setPending(false);
        announce('');
      }
    }
  }

  let content;
  if (!parent.value?.found) {
    content = <ParentReadState read={parent} id={id} connection={connection} />;
  } else if (!writable) {
    content = (
      <SpaceBetween size="s">
        <SpecializedDistributionNotice config={parent.value.distribution.DistributionConfig} />
        <Link href={returnTo} onFollow={follow}>
          Cancel
        </Link>
      </SpaceBetween>
    );
  } else {
    content = (
      <form ref={form} noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form
          errorText={checked ? validationSummary : undefined}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                formAction="submit"
                variant="primary"
                loading={pending}
                loadingText="Saving…"
                disabled={unsupported}
                disabledReason={unsupported ? `${CREATE} is not implemented by the emulator.` : undefined}
              >
                Create invalidation
              </Button>
            </SpaceBetween>
          }
        >
          <Container header={<Header variant="h2">Paths</Header>}>
            <div inert={pending}>
              <FormField
                description={`${REQUIRED_PATH} ${PATH_CONSTRAINT} ${WILDCARD_GUIDANCE}`}
                errorText={checked && !paths.length ? REQUIRED_PATH : undefined}
              >
                <AttributeEditor
                  ref={editor}
                  items={paths}
                  addButtonText="Add path"
                  removeButtonText="Remove"
                  customRowActions={({ itemIndex, ref }) => (
                    <Button
                      ref={ref}
                      formAction="none"
                      ariaLabel={`Remove path ${String(itemIndex + 1)}`}
                      onClick={() => handleRemovePath(itemIndex)}
                    >
                      Remove
                    </Button>
                  )}
                  onAddButtonClick={() => {
                    setPaths([...paths, '']);
                    setFocusRequest({ index: paths.length });
                  }}
                  definition={[
                    {
                      label: 'Object path',
                      errorText: (_, index) => (checked ? errors[index] : undefined),
                      control: (path, index) => (
                        <Input
                          name={`path-${index}`}
                          ariaLabel={`Path ${String(index + 1)}`}
                          value={path}
                          autoComplete={false}
                          spellcheck={false}
                          onChange={({ detail }) =>
                            setPaths(paths.map((value, at) => (at === index ? detail.value : value)))
                          }
                        />
                      ),
                    },
                  ]}
                />
              </FormField>
            </div>
          </Container>
        </Form>
      </form>
    );
  }

  return (
    <ContentLayout
      header={
        <BatchHeader
          title="Create invalidation"
          id={parent.value?.found === false ? undefined : id}
          onRefresh={parent.refresh}
          refreshDisabled={pending || discard || parent.failure?.kind === 'not-implemented'}
        />
      }
    >
      {announcement}
      {content}
      <DiscardDialog
        visible={discard}
        onAnswer={(answer) => {
          setDiscard(false);
          if (answer === 'discard') leave();
        }}
      />
    </ContentLayout>
  );
}

export function CreateInvalidationPage({ params, connection }: ScreenPageProps) {
  useShowsResources('invalidations');
  const id = params.id ?? '';
  return <CreateView key={JSON.stringify([id, connection.engineOrigin])} id={id} connection={connection} />;
}
