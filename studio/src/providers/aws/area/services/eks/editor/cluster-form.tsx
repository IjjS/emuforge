import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';

import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { WriteRefusal } from '../activity/write-dialog';
import { ComputeSection } from '../compute/compute-section';
import { ControlPlaneSection } from '../compute/control-plane-section';
import type { EditorSubject } from '../contracts';
import { CreationKeySection } from '../labels/creation-key-section';
import { CreationTagsSection } from '../labels/creation-tags-section';
import { PlacementSection } from '../labels/placement-section';
import { unavailableReason } from '../labels/unavailable-reason';
import { IdentityFields, NetworkFields } from '../network/fields';
import type { EksWrite } from '../queries';
import { SettingsSection } from '../settings';
import { ConfirmChanges } from './confirm-changes';
import { focusFirstError } from './focus-first-error';
import {
  draftConfirmations,
  draftErrors,
  errorCount,
  initialDraft,
  isDraftChanged,
  NO_ERRORS,
  updateChanges,
  type EditorDraft,
  type SectionKey,
} from './model';

const WORDS = {
  create: { action: 'Create cluster', pending: 'Requesting the cluster', failed: 'Could not create the cluster.' },
  edit: { action: 'Save changes', pending: 'Requesting the update', failed: 'Could not update the cluster.' },
};

interface ClusterFormProps {
  connection: AreaConnection;
  /** Stays the same for as long as the form is mounted. */
  subject: EditorSubject;
  write: Pick<EksWrite<never, unknown>, 'pending' | 'failure'>;
  /** Where "Cancel" leads. */
  leaveTo: string;
  /** Called with a checked draft, after any confirmation it needs. */
  onSend: (draft: EditorDraft, start: EditorDraft) => void;
}

/** The sections of a managed cluster as one form, for a new cluster and for an existing one. */
export function ClusterForm({ connection, subject, write, leaveTo, onSend }: ClusterFormProps) {
  const navigate = useNavigate();
  const [start] = useState(() => initialDraft(subject));
  const [draft, setDraft] = useState(start);
  const [tried, setTried] = useState(false);
  const [dialog, setDialog] = useState<'discard' | 'confirm'>();
  const fields = useRef<HTMLDivElement>(null);
  const submitButton = useRef<ButtonProps.Ref>(null);

  const { pending, failure } = write;
  const creating = subject.mode === 'create';
  const words = WORDS[subject.mode];
  const errors = draftErrors(subject, draft);
  const invalid = errorCount(errors);
  const shownErrors = tried ? errors : NO_ERRORS;
  const confirmations = creating ? [] : draftConfirmations(start, draft);
  const unchanged = !creating && Object.keys(updateChanges(start, draft)).length === 0;
  const blocked = unavailableReason(failure) ?? (unchanged ? 'No changes to save.' : undefined);

  function section<Key extends SectionKey>(key: Key) {
    return {
      connection,
      subject,
      draft: draft[key],
      onChange: (update: (current: EditorDraft[Key]) => EditorDraft[Key]) =>
        setDraft((current) => {
          const next = update(current[key]);
          return next === current[key] ? current : { ...current, [key]: next };
        }),
      errors: shownErrors[key],
      disabled: pending,
    };
  }

  function leave() {
    void navigate(leaveTo);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The Retry of a failed read inside a section submits the form around it.
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter && fields.current?.contains(submitter)) return;
    if (pending || dialog !== undefined || blocked !== undefined) return;
    if (invalid > 0) {
      flushSync(() => setTried(true));
      if (fields.current) focusFirstError(fields.current);
      return;
    }
    // Enter in a field submits too, and that field is disabled while the request is pending.
    submitButton.current?.focus();
    if (confirmations.length > 0) setDialog('confirm');
    else onSend(draft, start);
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit}>
        <Form
          errorText={
            tried && invalid > 0
              ? `${invalid === 1 ? '1 field needs' : `${String(invalid)} fields need`} attention.`
              : undefined
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (isDraftChanged(start, draft)) setDialog('discard');
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button
                ref={submitButton}
                variant="primary"
                loading={pending}
                loadingText={words.pending}
                disabled={!pending && blocked !== undefined}
                disabledReason={blocked}
              >
                {words.action}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <div ref={fields}>
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Cluster identity</Header>}>
                  <IdentityFields {...section('network')} />
                </Container>
                <Container header={<Header variant="h2">Networking</Header>}>
                  <NetworkFields {...section('network')} />
                </Container>
                <SettingsSection {...section('settings')} />
                <ComputeSection {...section('compute')} />
                <ControlPlaneSection {...section('controlPlane')} />
                {creating && (
                  <>
                    <PlacementSection {...section('placement')} />
                    <CreationKeySection {...section('encryption')} />
                    <CreationTagsSection {...section('tags')} />
                  </>
                )}
              </SpaceBetween>
            </div>
            {failure !== undefined && (
              <div role="alert">
                <WriteRefusal failure={failure} title={words.failed} />
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      <ConfirmChanges
        name={subject.mode === 'edit' ? subject.cluster.name : draft.network.name}
        changes={confirmations}
        visible={dialog === 'confirm'}
        onConfirm={() => {
          setDialog(undefined);
          onSend(draft, start);
        }}
        onDismiss={() => setDialog(undefined)}
      />
      <DiscardDialog
        visible={dialog === 'discard'}
        onAnswer={(answer) => {
          setDialog(undefined);
          if (answer === 'discard') leave();
        }}
      />
    </>
  );
}
