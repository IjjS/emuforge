import type { SigningRule } from '@aws-sdk/client-ecr';
import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import type { SigningProfileChoice } from '../registry-signing-api';
import { RegistrySigningProfile } from './registry-signing-profile';

const RULE_LIMIT = 10;

interface RuleDraft {
  id: number;
  start: SigningProfileChoice | undefined;
  profile: SigningProfileChoice | undefined;
  filters: string[];
}

interface RegistrySigningEditorProps {
  connection: AreaConnection;
  mode: 'create' | 'edit';
  rules: SigningRule[];
  pending: boolean;
  unavailable: boolean;
  feedback: ReactNode;
  onSave: (rules: SigningRule[]) => void;
  onDismiss: () => void;
}

export function RegistrySigningEditor({
  connection,
  mode,
  rules,
  pending,
  unavailable,
  feedback,
  onSave,
  onDismiss,
}: RegistrySigningEditorProps) {
  const [draft, setDraft] = useState<RuleDraft[]>(() =>
    rules.map(({ signingProfileArn, repositoryFilters }, id) => {
      const profile = signingProfileArn === undefined ? undefined : { arn: signingProfileArn };
      return { id, start: profile, profile, filters: (repositoryFilters ?? []).map(({ filter }) => filter ?? '') };
    }),
  );
  const nextId = useRef(rules.length);
  const [clearing, setClearing] = useState(false);
  const [typed, setTyped] = useState('');
  const confirmation = useRef<InputProps.Ref>(null);
  const save = useRef<ButtonProps.Ref>(null);
  const restoreSaveFocus = useRef(false);

  useEffect(() => {
    if (clearing) {
      confirmation.current?.focus();
    } else if (restoreSaveFocus.current) {
      restoreSaveFocus.current = false;
      save.current?.focus();
    }
  }, [clearing]);

  const valid = draft.every(
    ({ profile, filters }) => profile !== undefined && filters.every((filter) => filter.trim() !== ''),
  );
  const changed =
    mode === 'create' ||
    JSON.stringify(draft.map(({ profile, filters }) => [profile?.arn, filters])) !==
      JSON.stringify(
        rules.map((rule) => [rule.signingProfileArn, (rule.repositoryFilters ?? []).map(({ filter }) => filter ?? '')]),
      );
  const canSave = valid && changed && !pending && !unavailable;

  function handleDraft(id: number, patch: Partial<Pick<RuleDraft, 'profile' | 'filters'>>) {
    setDraft((current) => current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  }

  function handleSave() {
    if (!canSave) return;
    if (rules.length > 0 && draft.length === 0) {
      setTyped('');
      setClearing(true);
      return;
    }
    onSave(
      draft.map(({ profile, filters }) => ({
        signingProfileArn: profile?.arn,
        ...(filters.length === 0
          ? {}
          : { repositoryFilters: filters.map((filter) => ({ filter, filterType: 'WILDCARD_MATCH' })) }),
      })),
    );
  }

  function handleKeepEditing() {
    if (pending) return;
    restoreSaveFocus.current = true;
    setClearing(false);
  }

  function handleClear() {
    if (canSave && typed === 'clear') onSave([]);
  }

  return (
    <AreaModal
      visible
      size="large"
      header={
        clearing
          ? 'Clear all signing rules?'
          : mode === 'create'
            ? 'Create signing configuration'
            : 'Edit signing configuration'
      }
      closeAriaLabel="Close dialog"
      onDismiss={clearing ? handleKeepEditing : onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={clearing ? handleKeepEditing : onDismiss}>
              {clearing ? 'Keep editing' : 'Cancel'}
            </Button>
            {clearing ? (
              <Button
                variant="primary"
                loading={pending}
                disabled={!canSave || typed !== 'clear'}
                onClick={handleClear}
              >
                Clear rules
              </Button>
            ) : (
              <Button ref={save} variant="primary" loading={pending} disabled={!canSave} onClick={handleSave}>
                Save changes
              </Button>
            )}
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {feedback}
        {clearing ? (
          <>
            <Box variant="p">This clears all saved signing rules. The signing configuration will remain.</Box>
            <FormField label="To confirm, type clear.">
              <Input
                ref={confirmation}
                value={typed}
                readOnly={pending}
                autoComplete={false}
                spellcheck={false}
                onChange={({ detail }) => setTyped(detail.value)}
                onKeyDown={({ detail }) => {
                  if (detail.key === 'Enter' && !detail.isComposing) handleClear();
                }}
              />
            </FormField>
          </>
        ) : (
          <fieldset disabled={pending} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
            <SpaceBetween size="m">
              {draft.length === 0 && <Box color="text-body-secondary">No signing rules</Box>}
              {draft.map(({ id, start, profile, filters }, index) => (
                <Container
                  key={id}
                  header={
                    <Header
                      variant="h3"
                      actions={
                        <Button
                          ariaLabel={`Remove rule ${index + 1}`}
                          onClick={() => setDraft((current) => current.filter((rule) => rule.id !== id))}
                        >
                          Remove rule
                        </Button>
                      }
                    >
                      Rule {index + 1}
                    </Header>
                  }
                >
                  <SpaceBetween size="m">
                    <RegistrySigningProfile
                      connection={connection}
                      start={start}
                      value={profile}
                      index={index}
                      onChange={(value) => handleDraft(id, { profile: value })}
                    />
                    <AttributeEditor
                      items={filters.map((filter, index) => ({ filter, index }))}
                      addButtonText={`Add filter to rule ${index + 1}`}
                      removeButtonText="Remove filter"
                      removeButtonAriaLabel={({ index: item }) => `Remove filter ${item + 1} from rule ${index + 1}`}
                      definition={[
                        {
                          label: 'Repository filter',
                          control: ({ filter, index: filterIndex }) => (
                            <Input
                              value={filter}
                              ariaLabel={`Repository filter ${filterIndex + 1} for rule ${index + 1}`}
                              onChange={({ detail }) =>
                                handleDraft(id, {
                                  filters: filters.map((value, item) => (item === filterIndex ? detail.value : value)),
                                })
                              }
                            />
                          ),
                        },
                      ]}
                      onAddButtonClick={() => handleDraft(id, { filters: [...filters, ''] })}
                      onRemoveButtonClick={({ detail }) =>
                        handleDraft(id, { filters: filters.filter((_, item) => item !== detail.itemIndex) })
                      }
                    />
                  </SpaceBetween>
                </Container>
              ))}
              <Button
                disabled={draft.length >= RULE_LIMIT}
                onClick={() => {
                  const id = nextId.current++;
                  setDraft((current) => [...current, { id, start: undefined, profile: undefined, filters: [] }]);
                }}
              >
                Add rule
              </Button>
            </SpaceBetween>
          </fieldset>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
