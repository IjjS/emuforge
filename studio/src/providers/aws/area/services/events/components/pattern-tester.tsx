import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, useAnnouncer } from '../../../components/failure-states';
import { failureOf } from '../../../components/use-token-listing';
import { checkTesterTexts, sampleEvent } from '../pattern-test';
import { TEST_EVENT_PATTERN, testEventPattern } from '../pattern-test-api';

interface PatternTesterProps {
  connection: AreaConnection;
  ruleArn: string | undefined;
  pattern: string;
  ownPatternField?: boolean;
  onPatternChange?: (text: string) => void;
  onPatternError?: (text: string | undefined) => void;
}

type TestState =
  | { kind: 'pending' }
  | { kind: 'event-error'; text: string }
  | { kind: 'result'; text: string }
  | { kind: 'failure'; failure: RequestFailure };

function TestAnnouncement({ text }: { text: string }) {
  const [announcement, announce] = useAnnouncer();
  useEffect(() => {
    announce(text);
  }, [text, announce]);
  return announcement;
}

export function PatternTester({
  connection,
  ruleArn,
  pattern: givenPattern,
  ownPatternField = false,
  onPatternChange,
  onPatternError,
}: PatternTesterProps) {
  const [ownPattern, setOwnPattern] = useState(givenPattern);
  const pattern = ownPatternField ? ownPattern : givenPattern;
  const [event, setEvent] = useState(() => sampleEvent(pattern, ruleArn, new Date(), crypto.randomUUID()));
  const [testedPattern, setTestedPattern] = useState(pattern);
  const [patternError, setPatternError] = useState<string>();
  const [test, setTest] = useState<TestState>();
  const [unavailable, setUnavailable] = useState(false);
  const patternInput = useRef<TextareaProps.Ref>(null);
  const request = useRef<AbortController>(null);
  const reportedPattern = useRef<string>(undefined);
  const { engineOrigin } = connection;

  if (testedPattern !== pattern) {
    setTestedPattern(pattern);
    setPatternError(undefined);
    setTest(undefined);
  }

  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [pattern],
  );

  useLayoutEffect(() => {
    if (reportedPattern.current !== undefined && reportedPattern.current !== pattern) {
      reportedPattern.current = undefined;
      onPatternError?.(undefined);
    }
  }, [pattern, onPatternError]);

  function clearTest() {
    request.current?.abort();
    request.current = null;
    setTest(undefined);
  }

  function showErrors(errors: ReturnType<typeof checkTesterTexts>) {
    setTest(errors.event === undefined ? undefined : { kind: 'event-error', text: errors.event });
    if (errors.pattern !== undefined) {
      if (ownPatternField) {
        flushSync(() => setPatternError(errors.pattern));
        patternInput.current?.focus();
      } else {
        reportedPattern.current = pattern;
        onPatternError?.(errors.pattern);
      }
    }
  }

  async function handleTest() {
    if (request.current || unavailable) return;
    clearTest();
    const errors = checkTesterTexts(pattern, event);
    if (errors.pattern !== undefined || errors.event !== undefined) {
      showErrors(errors);
      return;
    }
    if (engineOrigin === undefined) {
      setTest({ kind: 'failure', failure: { kind: 'engine-did-not-answer', operation: TEST_EVENT_PATTERN } });
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setTest({ kind: 'pending' });
    try {
      const answer = await testEventPattern(engineOrigin, pattern, event, controller.signal);
      if (controller.signal.aborted) return;
      if (answer.kind === 'refused' && answer.failure.kind === 'other') {
        const { code, message } = answer.failure;
        showErrors({ [answer.field]: message ? `${code}: ${message}` : code });
      } else if (answer.kind !== 'refused') {
        setTest({
          kind: 'result',
          text: answer.kind === 'matches' ? 'The event matches the pattern.' : 'The event does not match the pattern.',
        });
      } else {
        setTest({ kind: 'failure', failure: answer.failure });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const failure = failureOf(error, TEST_EVENT_PATTERN);
      if (failure.kind === 'not-implemented') setUnavailable(true);
      setTest({ kind: 'failure', failure });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  const eventError = test?.kind === 'event-error' ? test.text : undefined;
  const result = test?.kind === 'result' ? test.text : '';
  const failure = test?.kind === 'failure' ? test.failure : undefined;
  const feedback = failure && !unavailable && actionFailureItem(failure, TEST_EVENT_PATTERN, engineOrigin);
  const content = (
    <SpaceBetween size="m">
      <Box variant="p">
        Sends the event to the emulator's pattern test. Nothing is sent to the bus and no rule changes.
      </Box>
      {ownPatternField && (
        <FormField label="Event pattern" errorText={patternError}>
          <Textarea
            ref={patternInput}
            value={pattern}
            onChange={({ detail }) => {
              clearTest();
              setOwnPattern(detail.value);
              onPatternChange?.(detail.value);
            }}
            rows={5}
            spellcheck={false}
          />
        </FormField>
      )}
      <FormField label="Event" errorText={eventError}>
        <Textarea
          value={event}
          onChange={({ detail }) => {
            clearTest();
            setEvent(detail.value);
          }}
          rows={12}
          spellcheck={false}
        />
      </FormField>
      <div>
        <Button
          formAction="none"
          loading={test?.kind === 'pending'}
          disabled={unavailable}
          onClick={() => void handleTest()}
        >
          Test
        </Button>
      </div>
      {result && <Box>{result}</Box>}
      <TestAnnouncement text={result} />
      {unavailable && <Box>Not implemented by the emulator (TestEventPattern).</Box>}
      {feedback && (
        <div role="alert">
          <Alert type={feedback.type} header={feedback.header}>
            {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
              'TestEventPattern failed. '}
            {feedback.content}
          </Alert>
        </div>
      )}
    </SpaceBetween>
  );
  return ownPatternField ? (
    <Container header={<Header variant="h2">Test pattern</Header>}>{content}</Container>
  ) : (
    content
  );
}
