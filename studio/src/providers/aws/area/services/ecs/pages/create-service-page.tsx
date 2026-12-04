import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import type { MultiselectProps } from '@cloudscape-design/components/multiselect';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceSelect } from '../../../components/choice-select';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import {
  actionFailureItem,
  Code,
  CodeAndMessage,
  ReadFailure,
  readFailureState,
} from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { usePagedChoices } from '../../../components/use-paged-choices';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { NotFound } from '../components/not-found';
import { ServiceNetworkFields } from '../components/service-network-fields';
import { CREATE_SERVICE_OPERATION } from '../create-service-api';
import { fargateRevisionChoices } from '../create-service-choices';
import {
  CREATE_SERVICE_START,
  SERVICE_TAG_LIMIT,
  checkServiceTags,
  createServiceDiffers,
  createServiceMessages,
  createServiceRequestOf,
  type CreateServiceField,
} from '../create-service-form';
import { useCreateService } from '../create-service-queries';
import { familyChoices } from '../definition-choices';
import {
  CLUSTERS_PATH,
  CLUSTERS_TITLE,
  CREATE_SERVICE_TITLE,
  SERVICES_AND_TASKS_WORD,
  clusterHref,
  registerHref,
  serviceHref,
} from '../format';
import { useCluster } from '../queries';
import { COUNT_RULE } from '../update-form';

const CREATING = 'Creating service';
const DUPLICATE_MESSAGE = 'Creation of service was not idempotent.';
const RENAME_SERVICE = 'Choose a different service name.';

// The area mounts its Flashbar with the first result already present.
function focusRefusal(node: HTMLSpanElement | null) {
  node?.focus();
}

function ClusterReadFailure({
  connection,
  failure,
  retry,
}: {
  connection: AreaConnection;
  failure: RequestFailure;
  retry: () => void;
}) {
  const status = readFailureState(failure, connection, 'cluster');
  if (failure.kind === 'not-implemented') {
    return (
      <Box textAlign="center">
        <SpaceBetween size="xs">
          <StatusIndicator type={status.type}>{status.first}</StatusIndicator>
          <Box>{status.detail}</Box>
          <Button disabled>Retry</Button>
        </SpaceBetween>
      </Box>
    );
  }
  const diagnostic = readFailureState(failure, { ...connection, result: undefined }, 'cluster');
  const disconnected =
    status.recovery && (failure.kind === 'emulator-did-not-answer' || failure.kind === 'engine-did-not-answer');
  return (
    <ReadFailure
      state={
        disconnected
          ? {
              ...status,
              detail: (
                <>
                  {diagnostic.first}
                  {diagnostic.detail && <>. {diagnostic.detail}</>}
                </>
              ),
            }
          : status
      }
      onRetry={retry}
    />
  );
}

export function CreateServicePage({ connection, params }: ScreenPageProps) {
  useShowsResources(SERVICES_AND_TASKS_WORD);
  const cluster = params.cluster ?? '';
  const read = useCluster(connection.engineOrigin, cluster);

  let content: ReactNode;
  if (read.failure !== undefined) {
    content = <ClusterReadFailure connection={connection} failure={read.failure} retry={read.refresh} />;
  } else if (read.value === undefined) {
    content = <StatusIndicator type="loading">Loading cluster</StatusIndicator>;
  } else if (!read.value.found) {
    content = (
      <NotFound
        heading={`No cluster named ${cluster}`}
        statement="The local emulator has no active cluster of this name."
        link={{ text: CLUSTERS_TITLE, href: CLUSTERS_PATH }}
      />
    );
  } else {
    content = <CreateServiceForm cluster={cluster} connection={connection} />;
  }

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={`Cluster ${cluster} · Launch type Fargate`}>
        {CREATE_SERVICE_TITLE}
      </Header>
      {content}
    </SpaceBetween>
  );
}

function CreateServiceForm({ cluster, connection }: { cluster: string; connection: AreaConnection }) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const follow = useFollow();
  const pageSignal = usePageSignal();
  const endpoint = connection.engineOrigin;
  const create = useCreateService(endpoint);
  const returnTo = clusterHref(cluster);

  const [held, setForm] = useState(CREATE_SERVICE_START);
  const [tried, setTried] = useState(false);
  const [presetRevision, setPresetRevision] = useState(true);
  const [unsupportedReason, setUnsupportedReason] = useState<ReactNode>();
  const [duplicateName, setDuplicateName] = useState<string>();
  const unsupportedReasonId = useId();
  const refusalId = useId();
  const refusalCount = useRef(0);
  const [pending, setPending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(0);

  const busy = useRef(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const familyRef = useRef<SelectProps.Ref>(null);
  const revisionRef = useRef<SelectProps.Ref>(null);
  const countRef = useRef<InputProps.Ref>(null);
  const subnetsRef = useRef<MultiselectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const fields: Record<CreateServiceField, typeof nameRef | typeof familyRef | typeof subnetsRef> = {
    name: nameRef,
    family: familyRef,
    revision: revisionRef,
    count: countRef,
    subnets: subnetsRef,
  };

  const families = familyChoices(endpoint);
  const revisions = fargateRevisionChoices(endpoint, held.family);
  const revisionList = usePagedChoices(revisions, presetRevision && held.family !== undefined, '');
  const form = { ...held, revision: held.revision ?? (presetRevision ? revisionList.choices?.[0] : undefined) };
  const errors = tried ? createServiceMessages(form) : {};
  const tagCheck = tried ? checkServiceTags(form.tags) : undefined;
  const unsupported = unsupportedReason !== undefined;
  const submitReasonId = unsupported ? unsupportedReasonId : undefined;
  const nameError = errors.name ?? (duplicateName === form.name.trim() ? RENAME_SERVICE : undefined);

  useEffect(() => {
    if (kept > 0) {
      cancelRef.current?.focus();
    }
  }, [kept]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current || unsupported) {
      return;
    }
    setTried(true);
    setDuplicateName(undefined);
    const request = createServiceRequestOf(cluster, form);
    if (request === undefined) {
      const messages = createServiceMessages(form);
      const first = (Object.keys(fields) as CreateServiceField[]).find((field) => messages[field] !== undefined);
      if (first !== undefined) {
        fields[first].current?.focus();
      } else {
        const tags = checkServiceTags(form.tags);
        const index = tags.firstInvalid;
        if (index !== undefined) {
          if (tags.errors[index] === undefined) tagsRef.current?.focusValue(index);
          else tagsRef.current?.focusKey(index);
        }
      }
      return;
    }

    busy.current = true;
    setPending(true);
    const signal = pageSignal();
    try {
      const name = await create(request, signal);
      if (!signal.aborted) {
        flash.handOver(serviceHref(cluster, name), [{ type: 'success', content: `Service ${name} created.` }]);
      }
    } catch (error) {
      if (!signal.aborted) {
        const failure = failureOf(error, CREATE_SERVICE_OPERATION);
        const item =
          failure.kind === 'other'
            ? {
                type: 'error' as const,
                header: 'The emulator did not create the service.',
                content: (
                  <>
                    <Code>{failure.operation}</Code>
                    {' · '}
                    <CodeAndMessage code={failure.code} message={failure.message} />
                  </>
                ),
              }
            : actionFailureItem(failure, CREATING, endpoint);
        if (
          failure.kind === 'other' &&
          failure.operation === CREATE_SERVICE_OPERATION &&
          failure.code === 'InvalidParameterException' &&
          failure.message === DUPLICATE_MESSAGE
        ) {
          setDuplicateName(request.serviceName);
        }
        if (failure.kind === 'not-implemented') {
          setUnsupportedReason(item.content);
        }
        // A previous item can still be visible during its exit animation.
        refusalCount.current += 1;
        const itemId = `${refusalId}-${String(refusalCount.current)}`;
        const refusalTitleId = `${itemId}-title`;
        const refusalDetailId = `${itemId}-detail`;
        flash.show([
          {
            ...item,
            header: (
              <span
                role="group"
                aria-labelledby={refusalTitleId}
                aria-describedby={item.content === undefined ? undefined : refusalDetailId}
                tabIndex={-1}
                ref={focusRefusal}
              >
                <span id={refusalTitleId}>{item.header}</span>
              </span>
            ),
            content: item.content === undefined ? undefined : <span id={refusalDetailId}>{item.content}</span>,
          },
        ]);
      }
    } finally {
      if (!signal.aborted) {
        busy.current = false;
        setPending(false);
      }
    }
  };

  const handleCancel = () => {
    if (createServiceDiffers(form)) {
      setAsking(true);
    } else {
      void navigate(returnTo);
    }
  };
  const handleDiscard = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') {
      void navigate(returnTo);
    } else {
      setKept((count) => count + 1);
    }
  };

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={unsupported}
                {...(submitReasonId === undefined ? {} : { ariaDescribedby: submitReasonId })}
                loading={pending}
                loadingText={CREATING}
              >
                {pending ? CREATING : CREATE_SERVICE_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Service configuration</Header>}>
              <SpaceBetween size="l">
                <FormField label="Service name" errorText={nameError}>
                  <Input
                    ref={nameRef}
                    value={form.name}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => setForm((current) => ({ ...current, name: detail.value }))}
                  />
                </FormField>
                <FormField
                  label="Task definition family"
                  errorText={errors.family}
                  constraintText={
                    <Link href={registerHref()} onFollow={follow}>
                      Register task definition
                    </Link>
                  }
                >
                  <ChoiceSelect
                    source={families}
                    connection={connection}
                    selectRef={familyRef}
                    things="task definition families"
                    value={form.family}
                    placeholder="Choose a family"
                    none="No task definitions"
                    onChange={(family) => {
                      if (form.family === family) return;
                      if (form.family !== undefined) setPresetRevision(false);
                      setForm((current) => ({ ...current, family, revision: undefined }));
                    }}
                  />
                </FormField>
                <FormField label="Revision" errorText={errors.revision}>
                  <ChoiceSelect
                    source={revisions}
                    connection={connection}
                    selectRef={revisionRef}
                    things="revisions"
                    lockedBy={form.family === undefined ? 'Task definition family' : undefined}
                    value={form.revision}
                    placeholder="Choose a revision"
                    none="This family has no active Fargate revisions."
                    onChange={(revision) => setForm((current) => ({ ...current, revision }))}
                  />
                </FormField>
                <FormField label="Desired tasks" constraintText={COUNT_RULE} errorText={errors.count}>
                  <Input
                    ref={countRef}
                    type="number"
                    inputMode="numeric"
                    value={form.count}
                    onChange={({ detail }) => setForm((current) => ({ ...current, count: detail.value }))}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Network</Header>}>
              <SpaceBetween size="l">
                <ServiceNetworkFields
                  connection={connection}
                  value={form}
                  subnetsRef={subnetsRef}
                  subnetError={errors.subnets}
                  onChange={(network) => setForm((current) => ({ ...current, ...network }))}
                />
              </SpaceBetween>
            </Container>
            <TagsField
              ref={tagsRef}
              rows={form.tags}
              onChange={(tags) => setForm((current) => ({ ...current, tags }))}
              errors={tagCheck?.errors}
              valueErrors={tagCheck?.valueErrors}
              maxRows={SERVICE_TAG_LIMIT}
              maxRowsReason="A service can have up to 50 tags."
              disabled={pending}
            />
            {unsupported && (
              <Box variant="p" color="text-status-inactive">
                <span id={unsupportedReasonId}>{unsupportedReason}</span>
              </Box>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscard} />}
    </>
  );
}
