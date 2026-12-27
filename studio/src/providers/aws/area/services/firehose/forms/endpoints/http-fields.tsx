import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef } from 'react';

import { AreaModal } from '../../../../components/area-modal';
import { optional } from '../../../../components/choice-select';
import { partOf, type Change, type GroupProps } from '../common/contract';
import { FixedField, TextField } from '../common/controls';
import { useFields } from '../common/fields-context';
import { OptionalSection } from '../common/form-fields';
import { RoleField } from '../common/held-field';
import { DeliveryFields } from './delivery-fields';
import {
  ATTRIBUTES_GUIDANCE,
  CONTENT_ENCODINGS,
  HTTP_BACKUP,
  HTTP_BUFFERING,
  KEY_GUIDANCE,
  MAX_ATTRIBUTES,
  NAME_GUIDANCE,
  newAttribute,
  replacesEndpoint,
  URL_GUIDANCE,
  withDecision,
  withEndpoint,
  type AttributeDraft,
  type EndpointDraft,
  type HttpDraft,
  type KeyDecision,
} from './http';
import { FieldGroup, SecretField } from './parts';
import { setterOf } from './texts';

const KEY_DECISIONS: readonly { value: KeyDecision; label: string; description: string }[] = [
  { value: 'enter', label: 'Enter a key', description: 'Sends the key you enter here with the endpoint.' },
  {
    value: 'omit',
    label: 'Continue without a key',
    description: 'Sends the endpoint without a key. Studio asks you to confirm this when you save.',
  },
];

function KeyField({ path, label, draft, onChange }: Omit<GroupProps<HttpDraft>, 'start'> & { label: string }) {
  const handleEndpoint: Change<EndpointDraft> = partOf(onChange, 'EndpointConfiguration');
  return (
    <SecretField
      path={`${path}.AccessKey`}
      label={label}
      description="Use a test value. The current key cannot be read back."
      constraint={KEY_GUIDANCE}
      thing="key"
      value={draft.EndpointConfiguration.AccessKey}
      onChange={setterOf(handleEndpoint, 'AccessKey')}
    />
  );
}

/** What becomes of the key when the endpoint is replaced. Nothing is chosen beforehand. */
function KeyDecisionFields({ path, draft, onChange }: Omit<GroupProps<HttpDraft>, 'start'>) {
  const { errors, pending, bind } = useFields();
  const { decision } = draft.EndpointConfiguration;
  const decisionPath = `${path}.decision`;
  return (
    <SpaceBetween size="m">
      <FormField
        label="Endpoint key"
        description="A changed URL or name replaces the whole endpoint, its key included."
        {...optional({ errorText: errors[decisionPath] })}
      >
        <RadioGroup
          ref={bind(decisionPath)}
          value={decision ?? null}
          readOnly={pending}
          items={KEY_DECISIONS}
          onChange={({ detail }) => onChange((latest) => withDecision(latest, detail.value as KeyDecision))}
        />
      </FormField>
      {decision === 'enter' && <KeyField path={path} label="Access key" draft={draft} onChange={onChange} />}
    </SpaceBetween>
  );
}

function EndpointFields({ path, start, draft, onChange }: GroupProps<HttpDraft>) {
  const { Url, Name } = draft.EndpointConfiguration;
  const props = { path, draft, onChange };
  return (
    <FieldGroup title="HTTP endpoint">
      <TextField
        path={`${path}.Url`}
        label="URL"
        constraint={URL_GUIDANCE}
        value={Url}
        onChange={(next) => onChange((latest) => withEndpoint(latest, start, { Url: next }))}
      />
      <TextField
        path={`${path}.Name`}
        label="Name - optional"
        constraint={NAME_GUIDANCE}
        value={Name}
        onChange={(next) => onChange((latest) => withEndpoint(latest, start, { Name: next }))}
      />
      {!draft.stored && <KeyField {...props} label="Access key - optional" />}
      {replacesEndpoint(draft, start) && <KeyDecisionFields {...props} />}
    </FieldGroup>
  );
}

function AttributesField({
  path,
  rows,
  onChange,
}: {
  path: string;
  rows: readonly AttributeDraft[];
  onChange: Change<readonly AttributeDraft[]>;
}) {
  const { errors, pending, bind, focus } = useFields();
  const adding = useRef(false);
  useEffect(() => {
    if (adding.current) focus(`${path}.${String(rows.length - 1)}.AttributeName`);
    adding.current = false;
  }, [rows, path, focus]);

  const column = (member: 'AttributeName' | 'AttributeValue', label: string) => ({
    label,
    errorText: (_: AttributeDraft, index: number) => errors[`${path}.${String(index)}.${member}`],
    control: (row: AttributeDraft, index: number) => (
      <Input
        ref={bind(`${path}.${String(index)}.${member}`)}
        value={row[member]}
        readOnly={pending}
        onChange={({ detail }) =>
          onChange((latest) => latest.map((each) => (each.id === row.id ? { ...each, [member]: detail.value } : each)))
        }
      />
    ),
  });
  return (
    <div role="group" aria-label="Request attributes - optional">
      <Box variant="awsui-key-label">Request attributes - optional</Box>
      <AttributeEditor<AttributeDraft>
        items={rows}
        definition={[column('AttributeName', 'Attribute name'), column('AttributeValue', 'Attribute value')]}
        empty="No request attributes."
        additionalInfo={ATTRIBUTES_GUIDANCE}
        addButtonText="Add attribute"
        removeButtonText="Remove"
        removeButtonAriaLabel={(row) => `Remove attribute ${String(rows.indexOf(row) + 1)}`}
        disableAddButton={pending || rows.length >= MAX_ATTRIBUTES}
        isItemRemovable={() => !pending}
        onAddButtonClick={() => {
          adding.current = true;
          const row = newAttribute();
          onChange((latest) => [...latest, row]);
        }}
        onRemoveButtonClick={({ detail }) => {
          const removed = rows[detail.itemIndex]?.id;
          onChange((latest) => latest.filter(({ id }) => id !== removed));
        }}
      />
    </div>
  );
}

export function HttpFields({ path, start, draft, onChange }: GroupProps<HttpDraft>) {
  const request = `${path}.RequestConfiguration`;
  const handleRequest = partOf(onChange, 'RequestConfiguration');
  return (
    <SpaceBetween size="l">
      <EndpointFields path={`${path}.EndpointConfiguration`} start={start} draft={draft} onChange={onChange} />
      <OptionalSection header="Request - optional" paths={[request]} defaultExpanded={start.stored}>
        <SpaceBetween size="m">
          <FixedField
            path={`${request}.ContentEncoding`}
            label="Content encoding"
            options={CONTENT_ENCODINGS}
            start={start.RequestConfiguration.ContentEncoding}
            value={draft.RequestConfiguration.ContentEncoding}
            onChange={setterOf(handleRequest, 'ContentEncoding')}
          />
          <AttributesField
            path={`${request}.CommonAttributes`}
            rows={draft.RequestConfiguration.CommonAttributes}
            onChange={partOf(handleRequest, 'CommonAttributes')}
          />
        </SpaceBetween>
      </OptionalSection>
      <RoleField
        path={`${path}.RoleARN`}
        label="Destination IAM role - optional"
        start={start.RoleARN}
        value={draft.RoleARN}
        optional
        onChange={setterOf(onChange, 'RoleARN')}
      />
      <DeliveryFields
        path={path}
        destination="the HTTP endpoint"
        start={start.delivery}
        draft={draft.delivery}
        onChange={partOf(onChange, 'delivery')}
        modes={HTTP_BACKUP}
        buffering={HTTP_BUFFERING}
      />
    </SpaceBetween>
  );
}

/** Asked before an edit that `losesKey` is sent. The form closes it on either answer and saves only on the second. */
export function KeyLossDialog({
  visible,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AreaModal
      visible={visible}
      header="Continue without a key?"
      closeAriaLabel="Close"
      onDismiss={onCancel}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button formAction="none" variant="link" onClick={onCancel}>
              Cancel
            </Button>
            <Button formAction="none" variant="primary" onClick={onConfirm}>
              Continue without a key
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      Saving without a key removes any existing endpoint key from this stream in your local emulator.
    </AreaModal>
  );
}
