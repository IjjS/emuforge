import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useImperativeHandle, useRef, type Ref } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { FixedField, TextField, type FieldState, type Focusable } from './controls';
import { optionalText, type AppSyncDraft, type ProviderDraft } from './draft';
import { API_TYPES, OMIT_EMPTY_SETTINGS, VISIBILITIES } from './options';
import { ProviderEditor } from './provider-editor';
import { SettingsFields } from './settings-fields';
import { providerPath, TAG_LIMIT, type DraftValidation } from './validation';

export interface AppSyncFieldsRef {
  focusField: (path: string) => void;
}

interface AppSyncFieldsProps {
  mode: 'create' | 'edit';
  value: AppSyncDraft;
  initial: AppSyncDraft;
  disabled?: boolean;
  /** Lock edits while keeping the input that submitted the form focusable. */
  pending?: boolean;
  validation?: DraftValidation | undefined;
  connection: AreaConnection;
  onChange: (value: AppSyncDraft) => void;
  ref?: Ref<AppSyncFieldsRef>;
}

/** The controlled fields shared by the create and edit forms. */
export function AppSyncFields({
  mode,
  value,
  initial,
  disabled = false,
  pending = false,
  validation,
  connection,
  onChange,
  ref,
}: AppSyncFieldsProps) {
  const controls = useRef(new Map<string, Focusable>());
  const tags = useRef<TagsFieldRef>(null);
  const nextRowId = useRef(Math.max(-1, ...value.additional.map(({ id }) => id)) + 1);
  const create = mode === 'create';
  const patch = (changes: Partial<AppSyncDraft>) => {
    if (!pending) onChange({ ...value, ...changes });
  };

  useImperativeHandle(
    ref,
    () => ({
      focusField(path) {
        const tag = /^tags\.(\d+)\.(key|value)$/.exec(path);
        if (tag) {
          if (tag[2] === 'key') tags.current?.focusKey(Number(tag[1]));
          else tags.current?.focusValue(Number(tag[1]));
        } else {
          controls.current.get(path)?.focus();
        }
      },
    }),
    [],
  );

  const state: FieldState = {
    disabled,
    pending,
    errors: validation?.fields ?? {},
    bind: (path) => (control) => {
      if (control === null) controls.current.delete(path);
      else controls.current.set(path, control);
    },
  };

  const handleAddProvider = () => {
    const id = nextRowId.current++;
    patch({ additional: [...value.additional, { id, fields: {} }] });
  };
  const handleProviderChange = (id: number, fields: ProviderDraft) => {
    patch({ additional: value.additional.map((row) => (row.id === id ? { id, fields } : row)) });
  };
  const handleRemoveProvider = (id: number) => {
    patch({ additional: value.additional.filter((row) => row.id !== id) });
  };

  const rowActionState = {
    disabled: disabled || pending,
    ...(pending && !disabled ? { disabledReason: 'Wait for the request to finish.' } : {}),
  };

  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            description={
              create ? OMIT_EMPTY_SETTINGS : 'Saving replaces the API settings. Clear an optional setting to remove it.'
            }
          >
            API details
          </Header>
        }
      >
        <SpaceBetween size="m">
          <TextField path="name" label="Name" state={state} value={value.name} onChange={(name) => patch({ name })} />
          {create ? (
            <ColumnLayout columns={2}>
              <FixedField
                path="apiType"
                label="API type"
                state={state}
                value={value.apiType}
                options={API_TYPES}
                onChange={(apiType) => patch({ apiType })}
                defaultValue="GRAPHQL"
                optionalValue
              />
              <FixedField
                path="visibility"
                label="Visibility"
                state={state}
                value={value.visibility}
                options={VISIBILITIES}
                onChange={(visibility) => patch({ visibility })}
                defaultValue="GLOBAL"
                optionalValue
              />
            </ColumnLayout>
          ) : (
            <KeyValuePairs
              columns={2}
              items={[
                { label: 'API type', value: initial.apiType ?? '-' },
                { label: 'Visibility', value: initial.visibility ?? '-' },
              ]}
            />
          )}
          <TextField
            path="ownerContact"
            label="Owner contact"
            state={state}
            value={value.ownerContact}
            onChange={(text) => patch({ ownerContact: optionalText(text, initial.ownerContact) })}
          />
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Authorization</Header>}>
        <SpaceBetween size="l">
          <ProviderEditor
            path="primary"
            primary
            state={state}
            connection={connection}
            value={value.primary}
            starting={initial.primary}
            onChange={(primary) => patch({ primary })}
          />
          <SpaceBetween size="m">
            <Header
              variant="h3"
              actions={
                <Button formAction="none" {...rowActionState} onClick={handleAddProvider}>
                  Add provider
                </Button>
              }
            >
              Additional authentication providers
            </Header>
            {value.additional.map(({ id, fields }, index) => (
              <Container
                key={id}
                header={
                  <Header
                    variant="h3"
                    actions={
                      <Button
                        formAction="none"
                        ariaLabel={`Remove provider ${index + 1}`}
                        {...rowActionState}
                        onClick={() => handleRemoveProvider(id)}
                      >
                        Remove
                      </Button>
                    }
                  >{`Provider ${index + 1}`}</Header>
                }
              >
                <ProviderEditor
                  path={providerPath(id)}
                  primary={false}
                  state={state}
                  connection={connection}
                  value={fields}
                  starting={initial.additional.find((row) => row.id === id)?.fields}
                  onChange={(changed) => handleProviderChange(id, changed)}
                />
              </Container>
            ))}
          </SpaceBetween>
        </SpaceBetween>
      </Container>
      <SettingsFields
        create={create}
        state={state}
        connection={connection}
        value={value}
        initial={initial}
        onChange={patch}
      />
      {create && (
        <TagsField
          rows={value.tags}
          onChange={(rows) => patch({ tags: rows })}
          disabled={disabled}
          readOnly={pending}
          errors={validation?.tags.errors}
          valueErrors={validation?.tags.valueErrors}
          maxRows={TAG_LIMIT}
          maxRowsReason="You can add up to 50 tags."
          numberRemoveButtons
          ref={tags}
        />
      )}
    </SpaceBetween>
  );
}
