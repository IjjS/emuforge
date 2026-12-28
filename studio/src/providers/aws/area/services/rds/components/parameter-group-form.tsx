import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { ChoiceSelect, optional } from '../../../components/choice-select';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import type { FlashItem } from '../../../components/page-flash';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { checkTagRows } from '../../../lib/tag-rows';
import { useFollowedChoices } from '../db-restore-queries';
import { PARAMETER_GROUP_OPERATIONS, type NewParameterGroup, type ParameterGroupKind } from '../parameter-group-api';
import {
  DESCRIPTION_LABEL,
  PARAMETER_GROUP_START,
  parameterGroupDiffers,
  parameterGroupErrors,
  type ParameterGroupDraft,
} from '../parameter-group-form';
import { PARAMETER_GROUP_WORDS } from '../parameter-group-kinds';
import { parameterFamilyChoices } from '../parameter-group-queries';

export interface ParameterGroupFormProps {
  kind: ParameterGroupKind;
  connection: AreaConnection;
  pending: boolean;
  failure: FlashItem | undefined;
  /** The emulator answered 501 for the creation. */
  unavailable: boolean;
  /** Runs on each press that may send, so an earlier refusal goes. */
  onTry: () => void;
  onCreate: (group: NewParameterGroup) => void;
}

/** A new parameter group's name, description, family and tags, the same for either kind. */
export function ParameterGroupForm({
  kind,
  connection,
  pending,
  failure,
  unavailable,
  onTry,
  onCreate,
}: ParameterGroupFormProps) {
  const { one, createTitle, listPath } = PARAMETER_GROUP_WORDS[kind];
  const nameLabel = `${one} name`;
  const pendingText = `Creating ${one}`;
  const navigate = useNavigate();
  const { engineOrigin } = connection;
  const [draft, setDraft] = useState<ParameterGroupDraft>(PARAMETER_GROUP_START);
  const [tried, setTried] = useState(false);
  const [goneFamily, setGoneFamily] = useState<string>();
  const nameRef = useRef<InputProps.Ref>(null);
  const descriptionRef = useRef<InputProps.Ref>(null);
  const familyRef = useRef<SelectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  // A failure takes the focus when it is shown, so a screen reader reads it at once.
  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  const change = (update: Partial<ParameterGroupDraft>) => {
    setDraft((current) => ({ ...current, ...update }));
  };

  // Each opening reads the families again: one the catalogue no longer names goes.
  const { family } = draft;
  const families = useFollowedChoices(parameterFamilyChoices(engineOrigin), (items) => {
    if (family === undefined) return;
    const fresh = items.find((item) => item.family === family.family);
    if (fresh === undefined) setGoneFamily(family.family);
    change({ family: fresh });
  });

  const errors = parameterGroupErrors(draft, nameLabel);
  const tags = checkTagRows(draft.tags);
  const shown = tried ? errors : undefined;
  const createReason = unavailable
    ? `The emulator does not implement ${PARAMETER_GROUP_OPERATIONS[kind].create}.`
    : undefined;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || createReason !== undefined) return;
    setTried(true);
    onTry();
    if (errors.name !== undefined) {
      nameRef.current?.focus();
    } else if (errors.description !== undefined) {
      descriptionRef.current?.focus();
    } else if (family === undefined) {
      familyRef.current?.focus();
    } else if (tags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(tags.firstInvalid);
    } else {
      onCreate({
        name: draft.name,
        description: draft.description,
        family: family.family,
        tags: tags.tags,
      });
    }
  };

  // "Cancel" leaves at once while nothing differs from the opening state; otherwise it asks (`aws-area.md`, entry 5).
  const [asking, setAsking] = useState(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  const handleCancel = () => {
    if (parameterGroupDiffers(draft)) {
      setAsking(true);
    } else {
      void navigate(listPath);
    }
  };
  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') {
      void navigate(listPath);
    } else {
      setKept((count) => count + 1);
    }
  };

  return (
    <>
      <form onSubmit={handleSubmit} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText={pendingText}
                disabled={createReason !== undefined}
                {...optional({ disabledReason: createReason })}
              >
                {pending ? pendingText : createTitle}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Name and family</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label={nameLabel}
                  description="The emulator stores the name in lowercase."
                  errorText={shown?.name}
                >
                  <Input
                    ref={nameRef}
                    value={draft.name}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => change({ name: detail.value })}
                  />
                </FormField>
                <FormField label={DESCRIPTION_LABEL} errorText={shown?.description}>
                  <Input
                    ref={descriptionRef}
                    value={draft.description}
                    autoComplete={false}
                    onChange={({ detail }) => change({ description: detail.value })}
                  />
                </FormField>
                <FormField
                  label="Parameter group family"
                  description="The engine and major version whose parameters the group holds."
                  errorText={shown?.family}
                  {...optional({
                    warningText:
                      family === undefined && goneFamily !== undefined
                        ? `${goneFamily} is no longer in the emulator's list.`
                        : undefined,
                  })}
                >
                  <ChoiceSelect
                    selectRef={familyRef}
                    source={families}
                    connection={connection}
                    things="parameter group families"
                    none="No parameter group families found."
                    placeholder="Choose a parameter group family"
                    triggerVariant="option"
                    value={family}
                    onChange={(choice) => {
                      setGoneFamily(undefined);
                      change({ family: choice });
                    }}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <TagsField
              ref={tagsRef}
              numberRemoveButtons
              rows={draft.tags}
              errors={tried ? tags.errors : undefined}
              onChange={(rows) => change({ tags: rows })}
            />
            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {/* Mounted only while it asks, so nothing of it is in the page before "Cancel" is pressed. */}
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </>
  );
}
