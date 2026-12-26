import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf, noEndpoint, usePageSignal } from '../../../components/use-token-listing';
import { withValues } from '../../../lib/ec2-client';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { Ec2ReadSelect } from '../components/ec2-read-choice';
import { unavailableRead, unavailableReason, type UnavailableRead } from '../components/ec2-read-unavailable';
import { SnapshotVolumeFailure } from '../components/snapshot-volume-failure';
import { createSnapshot, SNAPSHOT_OPERATIONS, type NewSnapshot } from '../snapshot-api';
import { SNAPSHOTS_PATH, SNAPSHOTS_WORD } from '../snapshot-format';
import { invalidateSnapshots, snapshotVolumeChoices } from '../snapshot-queries';
import { VOLUME_OPERATIONS, type Volume } from '../volume-api';

const CREATING = 'Creating snapshot';

/** `/aws/ec2/snapshots/create`. What was entered stays while the connection is down and once it is connected again. */
export function CreateSnapshotPage({ connection }: ScreenPageProps) {
  useShowsResources(SNAPSHOTS_WORD);
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const client = useQueryClient();
  const [volume, setVolume] = useState<Volume>();
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(0);
  const busy = useRef(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const volumeRef = useRef<SelectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  // The last read of the volumes that failed, until one succeeds or the connection is connected again.
  const [volumeFailure, setVolumeFailure] = useState<RequestFailure>();
  const [retrying, setRetrying] = useState(false);
  // The 501 that made the volumes unavailable, and which of the two controls asked: the field says its own.
  const [refused, setRefused] = useState<{ failure: UnavailableRead; by: 'field' | 'retry' }>();
  // One more each time the connection is connected again, so an open list of volumes is read again by itself.
  const [reconnects, setReconnects] = useState(0);
  const connected = connection.result?.kind === 'connected';
  const [seenConnected, setSeenConnected] = useState(connected);
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected) {
      setReconnects(reconnects + 1);
      setVolumeFailure(undefined);
      setRefused(undefined);
    }
  }

  const volumeChoices = snapshotVolumeChoices(engineOrigin);
  const readVolumesBy =
    (by: 'field' | 'retry'): ChoiceSource<Volume>['read'] =>
    async (at, text, token, signal) => {
      try {
        const answer = await volumeChoices.read(at, text, token, signal);
        if (!signal.aborted) setVolumeFailure(undefined);
        return answer;
      } catch (error) {
        if (!signal.aborted) {
          const reason = failureOf(error, VOLUME_OPERATIONS.describeVolumes);
          const unavailable = unavailableRead(reason);
          setVolumeFailure(reason);
          if (unavailable !== undefined) setRefused((current) => current ?? { failure: unavailable, by });
        }
        throw error;
      }
    };
  // The field stops by itself after a 501 of its own; after one of "Retry" it is given nothing to ask with.
  const refusedRetry = refused?.by === 'retry' ? refused.failure : undefined;
  const volumeSource: ChoiceSource<Volume> =
    refusedRetry === undefined
      ? { ...volumeChoices, key: [...volumeChoices.key, reconnects], read: readVolumesBy('field') }
      : {
          ...volumeChoices,
          key: [...volumeChoices.key, reconnects, 'unavailable'],
          read: () => Promise.resolve({ items: [] }),
        };
  const shownFailure = refused === undefined ? volumeFailure : refusedRetry;
  const volumeState = shownFailure && {
    failure: shownFailure,
    state: readFailureState(shownFailure, connection, 'volume list'),
  };

  // The list is closed by the time "Retry" is pressed and is read afresh when it opens: this asks whether it can be.
  const handleRetryVolumes = async () => {
    if (retrying || refused !== undefined || engineOrigin === undefined) return;
    const signal = pageSignal();
    setRetrying(true);
    try {
      await readVolumesBy('retry')(engineOrigin, '', undefined, signal);
    } catch {
      // The failure is shown with the field.
    } finally {
      if (!signal.aborted) setRetrying(false);
    }
  };

  // The emulator refuses a key that begins with "aws:".
  const checkedTags = checkTagRows(tags, undefined, { awsPrefix: true });
  const missingVolume = tried && volume === undefined;
  const dirty = volume !== undefined || description !== '' || tags.length > 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current || asking || unavailable) return;

    setTried(true);
    if (volume === undefined) {
      volumeRef.current?.focus();
      return;
    }
    if (checkedTags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(checkedTags.firstInvalid);
      return;
    }

    const signal = pageSignal();
    busy.current = true;
    setFailure(undefined);
    setPending(true);
    try {
      const id = await createSnapshot(
        engineOrigin ?? noEndpoint(),
        withValues<NewSnapshot>(
          { volumeId: volume.id },
          {
            description: description === '' ? undefined : description,
            tags: checkedTags.tags.length > 0 ? checkedTags.tags : undefined,
          },
        ),
        signal,
      );
      if (signal.aborted) return;
      flash.handOver(SNAPSHOTS_PATH, [{ type: 'success', content: `Created snapshot ${id}.` }]);
      invalidateSnapshots(client);
    } catch (error) {
      if (signal.aborted) return;
      busy.current = false;
      setPending(false);
      const reason = failureOf(error, SNAPSHOT_OPERATIONS.createSnapshot);
      setFailure(actionFailureItem(reason, 'Create snapshot', engineOrigin));
      setUnavailable(reason.kind === 'not-implemented');
    }
  };

  const handleCancel = () => {
    if (busy.current) return;
    if (dirty) setAsking(true);
    else void navigate(SNAPSHOTS_PATH);
  };

  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') void navigate(SNAPSHOTS_PATH);
    else setKept((count) => count + 1);
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="This creates a snapshot of the volume you choose. You can create new volumes from the snapshot."
      >
        Create snapshot
      </Header>
      <form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} loadingText={CREATING} disabled={unavailable}>
                Create snapshot
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Snapshot settings</Header>}>
              <SpaceBetween size="l">
                <FormField label="Volume" errorText={missingVolume ? 'Choose a volume.' : undefined}>
                  <Ec2ReadSelect
                    source={volumeSource}
                    connection={connection}
                    things="volumes"
                    none={refusedRetry === undefined ? 'No volumes found.' : unavailableReason(refusedRetry)}
                    ariaLabel="Volume"
                    placeholder="Choose a volume"
                    triggerVariant="option"
                    selectRef={volumeRef}
                    invalid={missingVolume}
                    value={volume}
                    held={pending ? CREATING : undefined}
                    onChange={setVolume}
                  />
                </FormField>
                {volumeState !== undefined && (volumeState.state.recovery || refusedRetry !== undefined) && (
                  <SnapshotVolumeFailure
                    {...volumeState}
                    retrying={retrying}
                    onRetry={() => void handleRetryVolumes()}
                  />
                )}
                <FormField label="Description - optional">
                  <Textarea
                    value={description}
                    rows={3}
                    disabled={pending}
                    onChange={({ detail }) => setDescription(detail.value)}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <TagsField
              ref={tagsRef}
              header="Snapshot tags - optional"
              rows={tags}
              onChange={setTags}
              errors={tried ? checkedTags.errors : undefined}
              disabled={pending}
            />
            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </SpaceBetween>
  );
}
