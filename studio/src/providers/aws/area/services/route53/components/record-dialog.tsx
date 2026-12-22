import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import Toggle from '@cloudscape-design/components/toggle';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { FixedChoiceDescription } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { CHANGE_RECORDS, changeRecord, missingRecordChangeResource } from '../record-changes-api';
import {
  BIAS_RULE,
  initialRecordDraft,
  MULTIVALUE_ALIAS_RULE,
  RECORD_ID_RULE,
  RECORD_NAME_RULE,
  RECORD_TTL_RULE,
  recordDraftChanged,
  recordDraftErrors,
  recordDraftSet,
  WEIGHT_RULE,
  type RecordRouting,
} from '../record-form';
import { recordTypeOptions } from '../record-types';
import type { RecordRow } from '../records-api';
import { AliasChoiceFields, HealthCheckChoiceField, RoutingChoiceFields } from './record-editor/choices';
import { useRecordChoiceFields, type RecordChoiceFields } from './record-editor/use-record-choice-fields';

interface RecordDialogProps {
  connection: AreaConnection;
  zoneId: string;
  zoneName: string;
  row?: RecordRow;
  onChanged: (name: string, type: RecordRow['type']) => void;
  onDismiss: () => void;
}

const policies: { label: string; description: string; routing: RecordRouting }[] = [
  {
    label: 'Simple',
    description: 'Send the record without a routing policy or record ID.',
    routing: { kind: 'simple' },
  },
  { label: 'Weighted', description: 'Send a weight with this record.', routing: { kind: 'weighted', weight: '' } },
  { label: 'Latency', description: 'Send a Region for latency routing.', routing: { kind: 'latency', region: '' } },
  {
    label: 'Failover',
    description: 'Send this record as primary or secondary.',
    routing: { kind: 'failover', role: '' },
  },
  {
    label: 'Geolocation',
    description: 'Send a continent, country or subdivision for this record.',
    routing: { kind: 'geolocation', location: { kind: 'continent', continent: '' } },
  },
  {
    label: 'Multivalue answer',
    description: 'Send values with multivalue answering enabled.',
    routing: { kind: 'multivalue' },
  },
  {
    label: 'Geoproximity',
    description: 'Send a location and an optional bias.',
    routing: { kind: 'geoproximity', location: { kind: 'region', region: '' }, bias: '' },
  },
  {
    label: 'CIDR',
    description: 'Send a CIDR collection and a location.',
    routing: { kind: 'cidr', collectionId: '', locationName: '' },
  },
];

export function RecordDialog({ connection, zoneId, zoneName, row, onChanged, onDismiss }: RecordDialogProps) {
  const [initial] = useState(() => initialRecordDraft(row));
  const [draft, setDraft] = useState(initial);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure; submission: number }>();
  const submission = useRef(0);
  const failure = refusal?.failure;
  const inFlight = useRef(false);
  const nameField = useRef<InputProps.Ref>(null);
  const ttlField = useRef<InputProps.Ref>(null);
  const valueField = useRef<TextareaProps.Ref>(null);
  const pageSignal = usePageSignal();
  const endpoint = connection.engineOrigin;
  const editing = row !== undefined;
  const routedEdit = row?.set.SetIdentifier !== undefined;
  const fixedSimplePolicy = editing && !routedEdit;
  const alias = draft.target.kind === 'alias' ? draft.target : undefined;
  const multivalue = draft.routing.kind === 'multivalue';
  const errors = recordDraftErrors(draft, row);
  const visibleErrors = tried ? errors : undefined;
  const choices = useRecordChoiceFields({
    connection,
    draft,
    original: editing ? initial : undefined,
    errors: visibleErrors,
    onChange: setDraft,
  });
  const unavailable = failure?.kind === 'not-implemented';
  const policyOptions = policies
    .filter(({ routing }) => !editing || (routing.kind !== 'simple') === routedEdit)
    .map(({ label, description, routing }) => ({
      value: routing.kind,
      label,
      description,
      ...(alias !== undefined &&
        routing.kind === 'multivalue' && {
          disabled: true,
          disabledReason: MULTIVALUE_ALIAS_RULE,
        }),
    }));
  const selectedPolicy = policyOptions.find(({ value }) => value === draft.routing.kind) ?? null;

  async function handleSubmit() {
    if (inFlight.current || unavailable || choices.pending || endpoint === undefined) return;
    if (row !== undefined && !recordDraftChanged(draft, row)) {
      onDismiss();
      return;
    }
    setTried(true);
    if (Object.values(errors).some((error) => error !== undefined)) {
      const first = errors.name ? nameField : errors.ttl ? ttlField : errors.value ? valueField : undefined;
      first?.current?.focus();
      return;
    }

    const set = recordDraftSet(draft, zoneName, row);
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    const attempt = ++submission.current;
    try {
      const result = await changeRecord(endpoint, zoneId, editing ? 'UPSERT' : 'CREATE', set, signal);
      if (signal.aborted) return;
      if (result.kind === 'changed') {
        onChanged(set.Name ?? draft.name, set.Type ?? draft.type);
      } else {
        setRefusal({ failure: result.failure, submission: attempt });
      }
    } catch (error) {
      if (!signal.aborted) setRefusal({ failure: failureOf(error, CHANGE_RECORDS), submission: attempt });
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      header={editing ? 'Edit record' : 'Create record'}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={unavailable || choices.pending || endpoint === undefined}
              loading={pending}
              onClick={() => void handleSubmit()}
            >
              {editing ? 'Save' : 'Create record'}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <div role="alert" aria-atomic="true">
        {refusal !== undefined && (
          <Box margin={{ bottom: 'm' }}>
            <RecordSaveFailure
              key={refusal.submission}
              failure={refusal.failure}
              connection={connection}
              zoneId={zoneId}
            />
          </Box>
        )}
      </div>
      <SpaceBetween size="m">
        {editing && (
          <Box color="text-body-secondary">
            {routedEdit
              ? 'The name, type and record ID identify this record.'
              : 'The name and type identify this record.'}
          </Box>
        )}
        {editing && (
          <div role="group" aria-label="Record identity">
            <SpaceBetween size="s">
              <KeyValuePairs items={[{ label: 'Record name', value: <NameText name={row.name} /> }]} />
              <KeyValuePairs
                columns={routedEdit ? 2 : 1}
                items={[
                  { label: 'Type', value: row.type },
                  ...(routedEdit ? [{ label: 'Record ID', value: <NameText name={row.set.SetIdentifier} /> }] : []),
                ]}
              />
            </SpaceBetween>
          </div>
        )}
        {!editing && (
          <FormField
            label="Record name"
            description="Leave empty for the zone's own name."
            constraintText={RECORD_NAME_RULE}
            errorText={visibleErrors?.name}
          >
            <SpaceBetween direction="horizontal" size="xs" alignItems="center">
              <Input
                ref={nameField}
                value={draft.name}
                readOnly={pending}
                onChange={({ detail }) => setDraft((current) => ({ ...current, name: detail.value }))}
              />
              <NameText name={zoneName} />
            </SpaceBetween>
          </FormField>
        )}
        {!editing && (
          <FormField label="Type">
            <Select
              options={recordTypeOptions}
              selectedOption={recordTypeOptions.find(({ value }) => value === draft.type) ?? null}
              disabled={pending}
              onChange={({ detail }) => {
                const type = recordTypeOptions.find(({ value }) => value === detail.selectedOption.value)?.value;
                if (type !== undefined) setDraft((current) => ({ ...current, type }));
              }}
            />
          </FormField>
        )}
        <Toggle
          description={multivalue ? MULTIVALUE_ALIAS_RULE : 'Use a target record instead of TTL and values.'}
          checked={alias !== undefined}
          disabled={pending || multivalue}
          onChange={({ detail }) => {
            const target = detail.checked
              ? initial.target.kind === 'alias'
                ? initial.target
                : { kind: 'alias' as const, hostedZoneId: '', dnsName: '', evaluateTargetHealth: false }
              : { kind: 'values' as const };
            setDraft((current) => ({ ...current, target }));
          }}
        >
          Alias
        </Toggle>
        {alias === undefined && (
          <FormField label="TTL (seconds)" constraintText={RECORD_TTL_RULE} errorText={visibleErrors?.ttl}>
            <Input
              ref={ttlField}
              type="number"
              value={draft.ttl}
              readOnly={pending}
              onChange={({ detail }) => setDraft((current) => ({ ...current, ttl: detail.value }))}
            />
          </FormField>
        )}
        {alias === undefined && (
          <FormField label="Value" description="One value per line." errorText={visibleErrors?.value}>
            <Textarea
              ref={valueField}
              value={draft.value}
              readOnly={pending}
              onChange={({ detail }) => setDraft((current) => ({ ...current, value: detail.value }))}
            />
          </FormField>
        )}
        {alias !== undefined && (
          <div inert={pending}>
            <AliasChoiceFields {...choices} />
          </div>
        )}
        {alias !== undefined && (
          <Checkbox
            checked={alias.evaluateTargetHealth}
            disabled={pending}
            description="Send whether to evaluate the target's health."
            onChange={({ detail }) =>
              setDraft((current) =>
                current.target.kind === 'alias'
                  ? { ...current, target: { ...current.target, evaluateTargetHealth: detail.checked } }
                  : current,
              )
            }
          >
            Evaluate target health
          </Checkbox>
        )}
        <FormField
          label="Routing policy"
          constraintText={
            fixedSimplePolicy
              ? 'Simple stays fixed because a routed record with the same name and type conflicts with this record.'
              : undefined
          }
          errorText={visibleErrors?.routing}
        >
          <Select
            options={policyOptions}
            selectedOption={selectedPolicy}
            placeholder="Choose a routing policy"
            triggerVariant="option"
            {...(selectedPolicy !== null && { ariaLabel: `${selectedPolicy.label} ${selectedPolicy.description}` })}
            renderOption={({ item }) =>
              item.type === 'trigger' && selectedPolicy !== null ? (
                <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
                  {selectedPolicy.label}
                  <FixedChoiceDescription>{selectedPolicy.description}</FixedChoiceDescription>
                </Box>
              ) : null
            }
            disabled={pending || fixedSimplePolicy}
            onChange={({ detail }) => {
              const policy = policies.find(({ routing }) => routing.kind === detail.selectedOption.value);
              if (policy === undefined || (alias !== undefined && policy.routing.kind === 'multivalue')) return;
              const routing = initial.routing.kind === policy.routing.kind ? initial.routing : policy.routing;
              setDraft((current) => ({ ...current, routing }));
            }}
          />
        </FormField>
        {!editing && draft.routing.kind !== 'simple' && (
          <FormField label="Record ID" constraintText={RECORD_ID_RULE} errorText={visibleErrors?.recordId}>
            <Input
              value={draft.recordId}
              readOnly={pending}
              onChange={({ detail }) => setDraft((current) => ({ ...current, recordId: detail.value }))}
            />
          </FormField>
        )}
        {draft.routing.kind !== 'simple' && draft.routing.kind !== 'weighted' && !multivalue && (
          <div inert={pending}>
            <RoutingChoiceFields {...choices} />
          </div>
        )}
        <RoutingTextFields {...choices} readOnly={pending} />
        <div inert={pending}>
          <HealthCheckChoiceField {...choices} />
        </div>
      </SpaceBetween>
    </AreaModal>
  );
}

function RoutingTextFields({ draft, errors, onChange, readOnly }: RecordChoiceFields & { readOnly: boolean }) {
  const { routing } = draft;
  function changeRouting(next: RecordRouting) {
    onChange((current) => ({ ...current, routing: next }));
  }

  if (routing.kind === 'weighted') {
    return (
      <FormField label="Weight" constraintText={WEIGHT_RULE} errorText={errors?.weight}>
        <Input
          type="number"
          value={routing.weight}
          readOnly={readOnly}
          onChange={({ detail }) => changeRouting({ ...routing, weight: detail.value })}
        />
      </FormField>
    );
  }
  if (routing.kind !== 'geoproximity') return null;
  const { location } = routing;
  return (
    <SpaceBetween size="m">
      {location.kind === 'coordinates' && (
        <FormField label="Latitude" errorText={errors?.latitude}>
          <Input
            value={location.latitude}
            readOnly={readOnly}
            onChange={({ detail }) => changeRouting({ ...routing, location: { ...location, latitude: detail.value } })}
          />
        </FormField>
      )}
      {location.kind === 'coordinates' && (
        <FormField label="Longitude" errorText={errors?.longitude}>
          <Input
            value={location.longitude}
            readOnly={readOnly}
            onChange={({ detail }) => changeRouting({ ...routing, location: { ...location, longitude: detail.value } })}
          />
        </FormField>
      )}
      <FormField label="Bias" constraintText={BIAS_RULE} errorText={errors?.bias}>
        <Input
          type="number"
          value={routing.bias}
          readOnly={readOnly}
          onChange={({ detail }) => changeRouting({ ...routing, bias: detail.value })}
        />
      </FormField>
    </SpaceBetween>
  );
}

function RecordSaveFailure({
  failure,
  connection,
  zoneId,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  zoneId: string;
}) {
  const feedback = actionFailureItem(failure, CHANGE_RECORDS, connection.engineOrigin);
  const missing = missingRecordChangeResource(failure, zoneId);
  const header =
    missing?.kind === 'missing-health-check'
      ? 'This health check is no longer in the emulator.'
      : missing?.kind === 'missing-zone'
        ? 'Hosted zone not found'
        : feedback.header;
  return (
    <Alert type={feedback.type} header={header}>
      {missing?.kind === 'missing-zone' && (
        <>
          Hosted zone ID <NameText name={missing.zoneId} />.{' '}
        </>
      )}
      {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
        `${CHANGE_RECORDS} failed. `}
      {feedback.content}
    </Alert>
  );
}
