import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { StateMachineType } from '@aws-sdk/client-sfn';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import { useState, type Ref } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DocumentField } from '../../../components/document-field';
import { actionFailureItem, Code } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { CREATE_OPERATIONS, type DefinitionCheck } from '../create-api';
import { formatJson, NOT_JSON_TO_FORMAT } from '../json-text';
import { useCheckDefinition } from '../queries';

// A state machine's definition (issue 86, requirement "A definition's field", S2 and S4): a JSON text with "Format",
// which indents it by two spaces when it parses, and "Check definition", which sends it with the form's type to
// `ValidateStateMachineDefinition` and shows the answer under the field. An answer belongs to the text and the type it
// was given for: once either changes it is gone. A check refused is shown under the field, the text kept; a check
// that answers 501 leaves "Check definition" unavailable.

const OPERATION = CREATE_OPERATIONS.validateStateMachineDefinition;

export const DEFINITION_LABEL = 'Definition';
const DESCRIPTION = 'The state machine in the Amazon States Language, as JSON.';

/** "1 problem", "2 problems". */
function problems(count: number): string {
  return count === 1 ? '1 problem' : `${String(count)} problems`;
}

interface Answer {
  text: string;
  type: StateMachineType;
  outcome: { check: DefinitionCheck } | { failure: RequestFailure };
}

interface DefinitionFieldProps {
  engineOrigin: string | undefined;
  value: string;
  onChange: (text: string) => void;
  type: StateMachineType;
  /** The form's message for the text (empty, not JSON), once it has been checked. */
  errorText?: string | undefined;
  disabled?: boolean | undefined;
  /** Replaces the field's description. */
  description?: string | undefined;
  textareaRef?: Ref<TextareaProps.Ref> | undefined;
}

export function DefinitionField({
  engineOrigin,
  value,
  onChange,
  type,
  errorText,
  disabled = false,
  description = DESCRIPTION,
  textareaRef,
}: DefinitionFieldProps) {
  const check = useCheckDefinition(engineOrigin);
  const pageSignal = usePageSignal();
  const [answer, setAnswer] = useState<Answer>();
  const [checking, setChecking] = useState(false);
  // A 501 of the check stays shown, and the check unavailable, whatever the text becomes.
  const [notImplemented, setNotImplemented] = useState<RequestFailure>();
  const unavailable = notImplemented !== undefined;
  // "Format" of a text that does not parse says so until the text changes.
  const [unformatted, setUnformatted] = useState<string>();

  const shown = answer !== undefined && answer.text === value && answer.type === type ? answer.outcome : undefined;
  const note = unformatted === value ? NOT_JSON_TO_FORMAT : undefined;

  async function handleCheck() {
    if (checking || unavailable) return;
    const text = value;
    const signal = pageSignal();
    setChecking(true);
    let outcome: Answer['outcome'];
    try {
      outcome =
        engineOrigin === undefined
          ? { failure: { kind: 'engine-did-not-answer', operation: OPERATION } }
          : { check: await check(text, type, signal) };
    } catch (error) {
      if (signal.aborted) return;
      outcome = { failure: failureOf(error, OPERATION) };
    }
    if (signal.aborted) return;
    setChecking(false);
    if ('failure' in outcome && outcome.failure.kind === 'not-implemented') {
      setNotImplemented(outcome.failure);
      return;
    }
    setAnswer({ text, type, outcome });
  }

  function handleFormat() {
    const formatted = formatJson(value);
    if (formatted.formatted) {
      setUnformatted(undefined);
      onChange(formatted.text);
    } else {
      setUnformatted(value);
    }
  }

  const failure = notImplemented ?? (shown !== undefined && 'failure' in shown ? shown.failure : undefined);
  const feedback = failure && actionFailureItem(failure, OPERATION, engineOrigin);
  const result = !unavailable && shown !== undefined && 'check' in shown ? shown.check : undefined;

  return (
    <SpaceBetween size="s">
      <DocumentField
        label={DEFINITION_LABEL}
        description={description}
        errorText={errorText ?? note}
        value={value}
        onChange={onChange}
        disabled={disabled}
        rows={16}
        {...(textareaRef === undefined ? {} : { textareaRef })}
      />
      <SpaceBetween direction="horizontal" size="xs">
        <Button formAction="none" disabled={disabled} onClick={handleFormat}>
          Format
        </Button>
        <Button
          formAction="none"
          disabled={disabled || unavailable}
          loading={checking}
          onClick={() => void handleCheck()}
        >
          Check definition
        </Button>
      </SpaceBetween>
      <div aria-live="polite">
        {result?.result === 'valid' && <StatusIndicator type="success">The definition is valid.</StatusIndicator>}
        {result?.result === 'invalid' && (
          <SpaceBetween size="xs">
            <StatusIndicator type="error">
              The emulator found {problems(result.diagnostics.length)} in the definition.
            </StatusIndicator>
            <ul aria-label="Problems in the definition">
              {result.diagnostics.map((diagnostic, index) => (
                <li key={index}>
                  {diagnostic.code !== undefined && <Code>{diagnostic.code}</Code>}
                  {diagnostic.message !== undefined && <> {diagnostic.message}</>}
                  {diagnostic.location !== undefined && (
                    <Box variant="span" color="text-body-secondary">
                      {' '}
                      at <Code>{diagnostic.location}</Code>
                    </Box>
                  )}
                </li>
              ))}
            </ul>
            {result.truncated && (
              <Box variant="small">The emulator gave only the first problems; fix them and check again.</Box>
            )}
          </SpaceBetween>
        )}
        {feedback && failure && (
          <Alert type={feedback.type} header={feedback.header}>
            {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
              `${OPERATION} failed. `}
            {feedback.content}
          </Alert>
        )}
      </div>
    </SpaceBetween>
  );
}
