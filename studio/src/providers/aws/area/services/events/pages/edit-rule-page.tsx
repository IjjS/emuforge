import type { DescribeRuleResponse } from '@aws-sdk/client-eventbridge';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import type { InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { PatternTester } from '../components/pattern-tester';
import { RuleFields } from '../components/rule-fields';
import { busFromParams, busPath, EDIT_RULE_TITLE, ruleFromParams, rulePath, RULES_PATH } from '../format';
import { useRule } from '../queries';
import { RULE_OPERATIONS } from '../rule-api';
import { PUT_RULE } from '../rule-create-api';
import { saveRule } from '../rule-edit-api';
import {
  editRuleInput,
  ruleEditForm,
  ruleFormDiffers,
  ruleRefusalField,
  validateRule,
  type RuleField,
  type RuleForm,
} from '../rule-form';

interface RuleAddress {
  connection: AreaConnection;
  bus: string;
  name: string;
}

type SaveError =
  | { kind: 'gone' }
  | { kind: 'field'; field: RuleField; message: string }
  | { kind: 'request'; failure: RequestFailure };

export function EditRulePage({ connection, params }: ScreenPageProps) {
  useShowsResources('rules');
  const bus = busFromParams(params);
  const name = ruleFromParams(params);
  return <EditRuleView key={JSON.stringify([bus, name])} connection={connection} bus={bus} name={name} />;
}

function EditRuleView({ connection, bus, name }: RuleAddress) {
  const read = useRule(connection.engineOrigin, bus, name);
  const [start, setStart] = useState<DescribeRuleResponse>();
  const handleFollow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const missing = read.value?.kind === 'not-found' ? read.value : undefined;
  const failure = read.failure && readFailureState(read.failure, connection, 'rule');
  const message = start ? '' : (failure?.firstText ?? (missing ? 'Rule not found' : ''));

  if (start === undefined && read.value?.kind === 'found') setStart(read.value.rule);

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  const header = (
    <Header variant="h1">
      {EDIT_RULE_TITLE} <ValueText kind="name" value={name} />
    </Header>
  );

  if (start) return <EditRuleForm connection={connection} bus={bus} name={name} rule={start} header={header} />;

  return (
    <SpaceBetween size="l">
      {header}
      <Container>
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            {failure ? (
              <>
                <StatusIndicator type={failure.type}>{failure.first}</StatusIndicator>
                {failure.detail !== undefined && <Box variant="p">{failure.detail}</Box>}
                {failure.recovery && (
                  <Link href="/" onFollow={handleFollow}>
                    Connection status
                  </Link>
                )}
                <Button onClick={read.refresh}>Try again</Button>
              </>
            ) : missing ? (
              <>
                <Box variant="strong">Rule not found</Box>
                {missing.message && (
                  <Box variant="p">
                    <ValueText kind="text" value={missing.message} />
                  </Box>
                )}
                <Button href={RULES_PATH} onFollow={handleFollow}>
                  Go to Rules
                </Button>
              </>
            ) : (
              <StatusIndicator type="loading">Loading rule</StatusIndicator>
            )}
          </SpaceBetween>
        </Box>
      </Container>
      {announcement}
    </SpaceBetween>
  );
}

function EditRuleForm({
  connection,
  bus,
  name,
  rule,
  header,
}: RuleAddress & { rule: DescribeRuleResponse; header: ReactNode }) {
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const submitId = useId();
  const refs = {
    description: useRef<TextareaProps.Ref>(null),
    pattern: useRef<TextareaProps.Ref>(null),
    rate: useRef<InputProps.Ref>(null),
    cron: useRef<InputProps.Ref>(null),
  };
  const [start] = useState(() => ruleEditForm(rule));
  const [form, setForm] = useState(start);
  const [tried, setTried] = useState(false);
  const [testerError, setTesterError] = useState<string>();
  const [saveError, setSaveError] = useState<SaveError>();
  const [pending, setPending] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const to = rulePath(bus, name);
  const changed = ruleFormDiffers(start, form);
  const validation = validateRule(form, { edit: true });
  const errors = {
    ...(tried && validation),
    ...((!tried || validation.pattern === undefined) && testerError && { pattern: testerError }),
    ...(saveError?.kind === 'field' && { [saveError.field]: saveError.message }),
  };
  const failure = saveError?.kind === 'request' ? saveError.failure : undefined;
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, failure.operation, engineOrigin);
  const ruleName = <ValueText kind="name" value={name} />;

  function handleChange(patch: Partial<RuleForm>) {
    if (inFlight.current) return;
    if (patch.pattern !== undefined && patch.pattern !== form.pattern) setTesterError(undefined);
    if (saveError?.kind === 'field') setSaveError(undefined);
    setForm((current) => ({ ...current, ...patch }));
  }

  function handlePatternError(message: string | undefined) {
    if (message === undefined) {
      setTesterError(undefined);
      return;
    }
    flushSync(() => setTesterError(message));
    refs.pattern.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    if ((submitter && submitter.id !== submitId) || inFlight.current || unavailable || askDiscard) return;
    setTried(true);
    setSaveError(undefined);
    const [first] = Object.keys(validation) as Array<keyof typeof refs>;
    if (first !== undefined) {
      refs[first].current?.focus();
      return;
    }
    if (!changed) {
      void navigate(to);
      return;
    }
    if (engineOrigin === undefined) {
      setSaveError({
        kind: 'request',
        failure: { kind: 'engine-did-not-answer', operation: RULE_OPERATIONS.describeRule },
      });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    let leaving = false;
    try {
      const result = await saveRule(engineOrigin, bus, name, form, signal);
      if (signal.aborted) return;
      if (result.kind === 'gone') {
        setSaveError({ kind: 'gone' });
        return;
      }
      leaving = true;
      flash.handOver(to, [{ type: 'success', content: <>Rule {ruleName} saved.</> }]);
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, PUT_RULE);
      const refusal = failure.operation === PUT_RULE && ruleRefusalField(failure, editRuleInput(form, bus, name, rule));
      if (refusal && failure.kind === 'other') {
        const field = refusal === 'schedule' ? form.scheduleKind : refusal;
        const reason = failure.message ? `${failure.code}: ${failure.message}` : failure.code;
        setSaveError({ kind: 'field', field, message: `PutRule failed. ${reason}` });
        refs[field].current?.focus();
      } else {
        setSaveError({ kind: 'request', failure });
      }
    } finally {
      if (!leaving && !signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={header}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (changed) setAskDiscard(true);
                  else void navigate(to);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                formAction="submit"
                loading={pending}
                disabled={unavailable}
                nativeButtonAttributes={{ id: submitId }}
              >
                Save
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <RuleFields
              connection={connection}
              form={form}
              errors={errors}
              shown={tried || testerError !== undefined}
              onChange={handleChange}
              defaultBus={bus === 'default'}
              bothOffered={start.trigger === 'both'}
              disabled={pending}
              refs={refs}
              initialRole={start.role}
              beforeDescription={
                <SpaceBetween size="m">
                  <div>
                    <Box variant="awsui-key-label">Rule name</Box>
                    {ruleName}
                  </div>
                  <div>
                    <Box variant="awsui-key-label">Event bus</Box>
                    <Link href={busPath(bus)} onFollow={handleFollow}>
                      <ValueText kind="name" value={bus} />
                    </Link>
                  </div>
                </SpaceBetween>
              }
            >
              <div inert={pending}>
                <SpaceBetween size="m">
                  <Header variant="h3">Test pattern</Header>
                  <PatternTester
                    connection={connection}
                    ruleArn={rule.Arn}
                    pattern={form.pattern}
                    onPatternError={handlePatternError}
                  />
                </SpaceBetween>
              </div>
            </RuleFields>
            {saveError?.kind === 'gone' && (
              <div role="alert">
                <Alert type="error">
                  Rule {ruleName} is no longer in your local emulator. Saving would create it again, so nothing was
                  saved.
                </Alert>
              </div>
            )}
            {feedback && (
              <div role="alert">
                <Alert type={feedback.type} header={feedback.header}>
                  {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                    `${failure.operation} failed. `}
                  {feedback.content}
                </Alert>
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {askDiscard && (
        <DiscardDialog
          visible
          onAnswer={(answer) => {
            setAskDiscard(false);
            if (answer === 'discard') void navigate(to);
          }}
        />
      )}
    </>
  );
}
