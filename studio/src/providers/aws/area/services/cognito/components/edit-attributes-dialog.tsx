import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { SchemaAttribute } from '../pool-api';
import { isEditableAttribute, planAttributeSave, withoutRemoved } from '../user-attributes';
import { attributeRowErrors, EMAIL_SENTENCE, halfwaySentence, type AttributeRow } from '../user-format';
import { useUserActions } from '../user-queries';
import type { UserAttribute } from '../users-api';
import { AttributeRows, type AttributeRowsRef } from './attribute-rows';

// "Edit attributes" (issue 134, requirement S7): a row for each attribute the user has that the pool's schema marks
// mutable, "Add attribute" for the mutable ones it lacks, `sub` and the immutable ones listed and not editable. A save
// sends at most two calls, the removals first. A refusal stays in the dialog with its rows; a refusal of the second
// call after the first succeeded is a half-way save, which the page is told of once. The dialog counts what a save
// sends from the attributes it opened with less the names already removed, so a second save never removes again.

export interface EditAttributesDialogProps {
  endpoint: string;
  poolId: string;
  /** The user's email, when the pool holds one: the dialog's first line names the user by it. */
  email?: string | undefined;
  /** The user's `Username` as listed or read: what the calls name the user by. */
  username: string;
  /** The user's attributes as read when the dialog opened; later reads do not change what it counts from. */
  attributes: readonly UserAttribute[];
  schema: readonly SchemaAttribute[];
  /** The operation that answered 501 before, in this page. */
  unavailable: string | undefined;
  onUnavailable: (operation: string) => void;
  /** The save is whole (or had nothing to send and closes at once through `onDismiss`). */
  onSaved: () => void;
  /** The removals were saved and the rest was not: the sentence the page keeps in the area's flash. */
  onHalfway: (sentence: string) => void;
  onDismiss: () => void;
}

export function EditAttributesDialog({
  endpoint,
  poolId,
  email,
  username,
  attributes,
  schema,
  unavailable,
  onUnavailable,
  onSaved,
  onHalfway,
  onDismiss,
}: EditAttributesDialogProps) {
  const actions = useUserActions(endpoint);
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const told = useRef(false);
  const submitRef = useRef<ButtonProps.Ref>(null);
  const failureRef = useRef<AlertProps.Ref>(null);
  const rowsRef = useRef<AttributeRowsRef>(null);
  const [baseline, setBaseline] = useState<readonly UserAttribute[]>(attributes);
  const [rows, setRows] = useState<AttributeRow[]>(() =>
    attributes
      .filter(({ name }) => isEditableAttribute(name, schema))
      .map(({ name, value }) => ({ attribute: name, value })),
  );
  const [pending, setPending] = useState(false);
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [halfway, setHalfway] = useState(false);
  const [opened] = useState(() => new Set(attributes.map(({ name }) => name)));
  const readOnly = attributes.filter(({ name }) => !isEditableAttribute(name, schema));
  const offered = schema.filter(({ name }) => isEditableAttribute(name, schema) && !opened.has(name));
  const required = new Set(schema.filter(({ required: needed }) => needed === true).map(({ name }) => name));
  const rowErrors = attributeRowErrors(rows);
  const shownFailure =
    failure ?? (unavailable === undefined ? undefined : ({ kind: 'not-implemented', operation: unavailable } as const));
  const feedback = shownFailure && actionFailureItem(shownFailure, shownFailure.operation, endpoint);
  const disabled = unavailable !== undefined || shownFailure?.kind === 'not-implemented';

  useEffect(() => {
    // Cloudscape moves focus to the heading when the dismiss button is hidden.
    if (pending) submitRef.current?.focus();
    if (failure) failureRef.current?.focus();
  }, [failure, pending]);

  const handleDismiss = () => {
    if (!inFlight.current) onDismiss();
  };

  const edit = (apply: () => void) => {
    if (!inFlight.current) apply();
  };

  const handleSave = async () => {
    if (disabled || inFlight.current) return;
    setTried(true);
    const invalid = rowErrors.findIndex(({ attribute, value }) => attribute !== undefined || value !== undefined);
    if (invalid >= 0) {
      rowsRef.current?.focus(invalid, rowErrors[invalid]?.attribute === undefined ? 'value' : 'attribute');
      return;
    }
    const plan = planAttributeSave(baseline, rows, schema);
    if (plan.remove.length === 0 && plan.update.length === 0) {
      onDismiss();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    setHalfway(false);
    const signal = pageSignal();
    let outcome;
    try {
      outcome = await actions.saveAttributes(poolId, username, plan, signal);
    } catch (error) {
      if (signal.aborted) return;
      setFailure(failureOf(error, 'AdminUpdateUserAttributes'));
      inFlight.current = false;
      setPending(false);
      return;
    }
    if (signal.aborted) return;
    if (outcome.kind === 'saved') {
      onSaved();
      return;
    }
    if (outcome.failure.kind === 'not-implemented') onUnavailable(outcome.failure.operation);
    setHalfway(outcome.removed);
    if (outcome.removed) {
      setBaseline((current) => withoutRemoved(current, plan.remove));
      if (!told.current) {
        told.current = true;
        onHalfway(halfwaySentence(outcome.failure));
      }
    }
    setFailure(outcome.failure);
    inFlight.current = false;
    setPending(false);
  };

  return (
    <AreaModal
      visible
      size="large"
      header={
        <>
          Edit attributes of <ValueText kind="name" value={username} />
        </>
      }
      closeAriaLabel="Close dialog"
      hideDismissButton={pending}
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              ref={submitRef}
              variant="primary"
              disabled={disabled}
              loading={pending}
              loadingText="Saving attributes"
              onClick={() => void handleSave()}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {email !== undefined && <Box variant="p">{email}</Box>}
        {feedback && (
          <div role="alert">
            <Alert ref={failureRef} type={feedback.type} header={halfway ? 'Attributes partly saved' : feedback.header}>
              {halfway && shownFailure !== undefined ? (
                halfwaySentence(shownFailure)
              ) : (
                <>
                  {(shownFailure?.kind === 'engine-did-not-answer' ||
                    shownFailure?.kind === 'emulator-did-not-answer') &&
                    `${shownFailure.operation} failed. `}
                  {feedback.content}
                </>
              )}
            </Alert>
          </div>
        )}
        <Box variant="p">{EMAIL_SENTENCE}</Box>
        {readOnly.length > 0 && (
          <SpaceBetween size="xs">
            <Header variant="h3">Attributes that cannot be changed</Header>
            {readOnly.map(({ name, value }) => (
              <div key={name}>
                <Box variant="awsui-key-label">{name}</Box>
                <ValueText kind="name" value={value} none="-" />
              </div>
            ))}
          </SpaceBetween>
        )}
        <SpaceBetween size="xs">
          <Header variant="h3">Attributes</Header>
          <AttributeRows
            ref={rowsRef}
            rows={rows}
            schema={offered}
            typed={schema}
            errors={rowErrors}
            showErrors={tried}
            disabled={pending}
            isFixed={(attribute) => opened.has(attribute)}
            isRemovable={(attribute) => !required.has(attribute)}
            onChange={(next) => edit(() => setRows(next))}
          />
        </SpaceBetween>
      </SpaceBetween>
    </AreaModal>
  );
}
