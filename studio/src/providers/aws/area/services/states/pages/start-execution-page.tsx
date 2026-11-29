import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DocumentField } from '../../../components/document-field';
import { actionFailureItem, ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { ExpressResultView } from '../components/express-result';
import { executionHref, executionName, machineHref, machineLabel, STATE_MACHINES_PATH, typeWord } from '../format';
import { formatJson, inputError, NOT_JSON_TO_FORMAT } from '../json-text';
import { NAME_RULE, nameError } from '../name-rule';
import { useStartExecution, useStateMachine, type StartResult } from '../queries';
import { isEmulatorTimeout, START_OPERATIONS, type ExpressResult } from '../start-api';
import { STATE_MACHINES_TITLE } from './state-machine-list-page';

// S5, "Start execution" (issue 86, requirement "The forms", S5; design task 3): the input and the optional name of one
// execution of a machine. A Standard machine's name is checked against the machine's own executions first, since the
// emulator answers a start of a name the machine used with the earlier execution; the start then leads to S6 with the
// flash handed over. An Express machine starts synchronously: the result is shown below the form, held in this page's
// state because no read follows it, and what was entered stays. The engine waits 60 seconds for an answer; an Express
// execution that runs longer ends here as the emulator not answering, with EmuForge's sentence.

export const START_EXECUTION_TITLE = 'Start execution';

const START = 'Start';
const STARTING = 'Starting';
const INITIAL_INPUT = '{}';

/** What the name's field says of a name the machine used. */
function heldMessage(name: string): string {
  return `This state machine already has an execution named ${name}. Starting it again would return that execution.`;
}

/** What follows the emulator not answering a synchronous start. */
export const EXPRESS_TIMEOUT_NOTE =
  'The emulator may still be running this execution. An Express execution is not kept, so its result cannot be read later.';

interface Shown {
  result: ExpressResult;
  /** The name typed for the start that gave it. */
  typed: string;
}

export function StartExecutionPage({ connection, params }: ScreenPageProps) {
  useShowsResources('executions');
  const arn = params['arn'] ?? '';
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const handleFollow = useFollow();
  const start = useStartExecution(engineOrigin);
  const read = useStateMachine(engineOrigin, arn);
  const found = read.value?.kind === 'found' ? read.value.machine : undefined;
  const missing = read.value?.kind === 'not-found' ? read.value : undefined;
  const readFailure = read.failure ? readFailureState(read.failure, connection, 'state machine') : undefined;
  const express = found?.type === 'EXPRESS';
  const operation = express ? START_OPERATIONS.startSyncExecution : START_OPERATIONS.startExecution;

  const [name, setName] = useState('');
  const [input, setInput] = useState(INITIAL_INPUT);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  // The name the machine was found to have used; said at the name's field while the name is unchanged.
  const [held, setHeld] = useState<string>();
  const [shown, setShown] = useState<Shown>();
  const [unformatted, setUnformatted] = useState<string>();
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const inputField = useRef<TextareaProps.Ref>(null);

  const [announcement, announce] = useAnnouncer();
  const message = readFailure?.firstText ?? (missing ? 'State machine not found' : '');
  useEffect(() => {
    announce(message);
  }, [announce, message]);

  const nameMessage = nameError(name, { required: false }) ?? (held === name ? heldMessage(name) : undefined);
  const showName = tried || held === name;
  const inputMessage = inputError(input);
  const note = unformatted === input ? NOT_JSON_TO_FORMAT : undefined;
  const unavailable = failure?.kind === 'not-implemented' && failure.operation === operation;
  const feedback = failure && actionFailureItem(failure, failure.operation, engineOrigin);
  const timedOut = failure !== undefined && isEmulatorTimeout(failure);

  function change(update: () => void) {
    if (!inFlight.current) update();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || unavailable || found === undefined) return;
    setTried(true);
    if (nameError(name, { required: false }) !== undefined) {
      nameInput.current?.focus();
      return;
    }
    if (inputMessage !== undefined) {
      inputField.current?.focus();
      return;
    }
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation });
      return;
    }
    const signal = pageSignal();
    const typed = name;
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    setHeld(undefined);
    setShown(undefined);
    let result: StartResult;
    try {
      result = await start(
        { machineArn: found.arn, type: express ? 'EXPRESS' : 'STANDARD', name: typed, input },
        signal,
      );
    } catch (error) {
      if (signal.aborted) return;
      inFlight.current = false;
      setPending(false);
      setFailure(failureOf(error, operation));
      return;
    }
    if (signal.aborted) return;
    inFlight.current = false;
    setPending(false);
    if (result.kind === 'held') {
      setHeld(typed);
      nameInput.current?.focus();
    } else if (result.kind === 'express') {
      setShown({ result: result.result, typed });
    } else {
      const started = executionName(result.arn)?.name ?? typed;
      flash.handOver(executionHref(result.arn), [
        {
          type: 'success',
          content: (
            <>
              Execution <NameText name={started} /> started.
            </>
          ),
        },
      ]);
    }
  }

  function handleFormat() {
    const formatted = formatJson(input);
    if (formatted.formatted) {
      setUnformatted(undefined);
      change(() => {
        setInput(formatted.text);
      });
    } else {
      setUnformatted(input);
    }
  }

  const machineName =
    found === undefined ? '' : machineLabel({ arn: found.arn, ...(found.name ? { name: found.name } : {}) });

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={<Header variant="h1">{START_EXECUTION_TITLE}</Header>}
          actions={
            found !== undefined && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  variant="link"
                  formAction="none"
                  disabled={pending}
                  onClick={() => {
                    void navigate(machineHref(found.arn));
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  formAction="submit"
                  loading={pending}
                  loadingText={STARTING}
                  disabled={unavailable}
                >
                  {START}
                </Button>
              </SpaceBetween>
            )
          }
        >
          <SpaceBetween size="l">
            {found === undefined && read.loading && (
              <Container>
                <Box textAlign="center">
                  <StatusIndicator type="loading">Loading state machine</StatusIndicator>
                </Box>
              </Container>
            )}
            {readFailure !== undefined && (
              <Container>
                <ReadFailure state={readFailure} onRetry={read.refresh} />
              </Container>
            )}
            {missing !== undefined && (
              <Container>
                <Box textAlign="center" color="inherit">
                  <SpaceBetween size="xxs">
                    <Box variant="strong" color="inherit">
                      State machine not found
                    </Box>
                    {missing.message !== undefined && (
                      <Box variant="p" color="inherit">
                        <ValueText kind="text" value={missing.message} />
                      </Box>
                    )}
                    <Link href={STATE_MACHINES_PATH} onFollow={handleFollow}>
                      View {STATE_MACHINES_TITLE.toLowerCase()}
                    </Link>
                  </SpaceBetween>
                </Box>
              </Container>
            )}
            {found !== undefined && (
              <>
                <Container header={<Header variant="h2">State machine</Header>}>
                  <KeyValuePairs
                    columns={2}
                    ariaLabel="State machine"
                    items={[
                      {
                        label: 'Name',
                        value: (
                          <Link href={machineHref(found.arn)} onFollow={handleFollow}>
                            <ValueText kind="name" value={machineName} />
                          </Link>
                        ),
                      },
                      { label: 'Type', value: <ValueText kind="fixed" value={typeWord(found.type)} /> },
                    ]}
                  />
                </Container>
                <Container header={<Header variant="h2">Execution</Header>}>
                  <SpaceBetween size="l">
                    <FormField
                      label="Name - optional"
                      description="Left empty, the emulator gives the execution a name of its own."
                      constraintText={NAME_RULE}
                      errorText={showName ? nameMessage : undefined}
                    >
                      <Input
                        ref={nameInput}
                        value={name}
                        readOnly={pending}
                        invalid={showName && nameMessage !== undefined}
                        autoComplete={false}
                        spellcheck={false}
                        onChange={({ detail }) => {
                          change(() => {
                            setName(detail.value);
                          });
                        }}
                      />
                    </FormField>
                    <SpaceBetween size="s">
                      <DocumentField
                        label="Input"
                        description="Any JSON value."
                        errorText={tried ? inputMessage : note}
                        value={input}
                        onChange={(text) => {
                          change(() => {
                            setInput(text);
                          });
                        }}
                        disabled={pending}
                        rows={10}
                        textareaRef={inputField}
                      />
                      <Button formAction="none" disabled={pending} onClick={handleFormat}>
                        Format
                      </Button>
                    </SpaceBetween>
                  </SpaceBetween>
                </Container>
                {feedback && failure && (
                  <div role="alert">
                    <Alert type={feedback.type} header={feedback.header}>
                      {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                        `${failure.operation} failed. `}
                      {feedback.content}
                      {timedOut && ` ${EXPRESS_TIMEOUT_NOTE}`}
                    </Alert>
                  </div>
                )}
                <div aria-live="polite">
                  {shown !== undefined && <ExpressResultView result={shown.result} typed={shown.typed} />}
                </div>
              </>
            )}
            {announcement}
          </SpaceBetween>
        </Form>
      </form>
    </>
  );
}
