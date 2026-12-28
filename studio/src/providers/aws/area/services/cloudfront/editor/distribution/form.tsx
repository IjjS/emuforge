import type { DistributionConfig } from '@aws-sdk/client-cloudfront';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useNavigate } from 'react-router';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';

import { type RequestFailure } from '../../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../../components/discard-dialog';
import type { AreaConnection } from '../../../../components/emulator-line';
import { actionFailureItem, useAnnouncer } from '../../../../components/failure-states';
import { NameText } from '../../../../components/name-text';
import { usePageFlash } from '../../../../components/page-flash';
import { TagEditor } from '../../../../components/tag-editor';
import { failureOf, usePageSignal } from '../../../../components/use-token-listing';
import { isDistributionVersionConflict } from '../../detail/delete-api';
import { VERSION_CHANGED } from '../../detail/messages';
import { distributionPath, DISTRIBUTIONS_PATH } from '../../paths';
import { behaviorTargets, DefaultBehaviorEditor, PathBehaviorsEditor } from '../behaviors';
import { OriginGroupsEditor, OriginsEditor } from '../origins';
import {
  CustomErrorsEditor,
  GeneralSettingsEditor,
  GeoRestrictionsEditor,
  LoggingEditor,
  SecurityAssociationsEditor,
  ViewerCertificateEditor,
} from '../settings';
import { CONFIG_OPERATIONS, createDistribution, createTaggedDistribution, updateDistribution } from './api';
import { configuration, contentKey, createDraft, validateDraft, type Draft } from './draft';
import { useRetireWrittenDistributionReads } from './queries';
import { revealError, validationFeedback } from './validation-feedback';

export interface EditSnapshot {
  id: string;
  arn: string | undefined;
  config: DistributionConfig;
  etag: string;
  onReload: () => void;
}

export function DistributionFormHeader({
  id,
  showEditGuidance = false,
}: {
  id?: string | undefined;
  showEditGuidance?: boolean | undefined;
}) {
  return (
    <Header
      variant="h1"
      description={
        id === undefined ? (
          'Optional settings you leave unset are omitted from the request.'
        ) : (
          <SpaceBetween size="xxs">
            <div>
              Distribution ID <NameText name={id} />
            </div>
            {showEditGuidance && (
              <div>Saving sends the full configuration. Clearing an optional setting can restore its default.</div>
            )}
          </SpaceBetween>
        )
      }
    >
      {id === undefined ? 'Create distribution' : 'Edit distribution'}
    </Header>
  );
}

function writeFeedback(
  failure: RequestFailure,
  endpoint: string | undefined,
  editing: boolean,
  onReload: (() => void) | undefined,
) {
  const item = actionFailureItem(failure, failure.operation, endpoint);
  if (failure.kind === 'not-implemented') return item;

  return {
    ...item,
    header: editing ? 'Could not update distribution.' : 'Could not create distribution.',
    content: (
      <>
        {isDistributionVersionConflict(failure) && <div>{VERSION_CHANGED}</div>}
        <div>
          {item.header}. {item.content}
        </div>
        {failure.kind === 'engine-did-not-answer' && (
          <div>{failure.operation} failed. Reconnect to the engine and retry.</div>
        )}
        {failure.kind === 'emulator-did-not-answer' && (
          <div>{failure.operation} failed. Start the local emulator and retry.</div>
        )}
        {onReload !== undefined && (
          <Box padding={{ top: 'xs' }}>
            <Button formAction="none" onClick={onReload}>
              Reload
            </Button>
          </Box>
        )}
      </>
    ),
  };
}

export function DistributionForm({ connection, edit }: { connection: AreaConnection; edit?: EditSnapshot }) {
  const endpoint = connection.engineOrigin;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const retireReads = useRetireWrittenDistributionReads();
  const unchangedReasonId = useId();
  const [announcement, announce] = useAnnouncer();
  const [draft, setDraft] = useState(() => createDraft(edit?.config));
  const [openingKey] = useState(() => contentKey(configuration(draft, edit?.config), draft.tags));
  const [discard, setDiscard] = useState<'leave' | 'reload'>();
  const [pending, setPending] = useState(false);
  const [tried, setTried] = useState(false);
  const [invalidAttempt, setInvalidAttempt] = useState(0);
  const [feedback, setFeedback] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const [unsupported, setUnsupported] = useState<ReadonlySet<RequestFailure['operation']>>(() => new Set());
  const inFlight = useRef(false);
  const fields = useRef<HTMLDivElement>(null);
  const revealedAttempt = useRef(0);
  const retireFailure = useRef<() => void>(undefined);
  const reload = useRef<() => void>(undefined);
  const submission = useRef<{ content: string; reference: string }>(undefined);
  const config = configuration(draft, edit?.config);
  const dirty = openingKey !== contentKey(config, draft.tags);
  const unchangedEdit = edit !== undefined && !dirty;
  const targets = behaviorTargets(draft.origins, draft.groups);
  const validation = tried ? validateDraft(draft, targets) : undefined;
  const invalid = validation?.invalid;
  const operation =
    edit !== undefined
      ? CONFIG_OPERATIONS.update
      : draft.tags.length === 0
        ? CONFIG_OPERATIONS.create
        : CONFIG_OPERATIONS.createTagged;
  const blocked = unsupported.has(operation);
  const showUnchangedReason = unchangedEdit && !conflict && !blocked;

  useEffect(() => {
    const region = fields.current;
    if (!invalid || !region) return;

    let observer: MutationObserver | undefined;
    const frame = requestAnimationFrame(() => {
      const first = validationFeedback(region);
      setFeedback(first?.text ?? 'Review the fields with errors.');
      if (!first || revealedAttempt.current === invalidAttempt) return;

      const reveal = () => {
        if (revealError(first)) {
          revealedAttempt.current = invalidAttempt;
          observer?.disconnect();
        }
      };

      // Validation opens invalid rows. Cloudscape clears their inert state in a passive effect.
      observer = new MutationObserver(reveal);
      observer.observe(region, { attributes: true, attributeFilter: ['inert'], subtree: true });
      reveal();
    });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [draft, invalid, invalidAttempt]);

  function change<K extends keyof Draft>(section: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [section]: value }));
  }

  function leave() {
    void navigate(edit === undefined ? DISTRIBUTIONS_PATH : distributionPath(edit.id));
  }

  function reloadNow() {
    retireFailure.current?.();
    edit?.onReload();
  }

  function handleReload() {
    if (dirty) setDiscard('reload');
    else reloadNow();
  }

  // The flash keeps the action it was shown with, while the draft can still change.
  useLayoutEffect(() => {
    reload.current = handleReload;
  });

  function handleFailure(failure: RequestFailure) {
    const stale = edit !== undefined && isDistributionVersionConflict(failure);
    if (failure.kind === 'not-implemented') setUnsupported((current) => new Set([...current, operation]));
    if (stale) setConflict(true);
    const item = writeFeedback(failure, endpoint, edit !== undefined, stale ? () => reload.current?.() : undefined);
    flash.show([item], (retire) => {
      retireFailure.current = retire;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || discard || blocked || conflict || unchangedEdit) return;
    setTried(true);
    const checked = validation ?? validateDraft(draft, targets);
    if (checked.invalid) {
      setInvalidAttempt((attempt) => attempt + 1);
      return;
    }
    if (endpoint === undefined) {
      handleFailure({ kind: 'engine-did-not-answer', operation });
      return;
    }

    const signal = pageSignal();
    const creating = edit === undefined;
    inFlight.current = true;
    setPending(true);
    retireFailure.current?.();
    announce('Saving…');
    try {
      let destination: { id: string; arn: string | undefined };
      if (creating) {
        const { tags } = checked.tags;
        const content = contentKey(config, tags);
        if (submission.current?.content !== content) submission.current = { content, reference: crypto.randomUUID() };
        const request = { ...config, CallerReference: submission.current.reference };
        destination = tags.length
          ? await createTaggedDistribution(
              endpoint,
              request,
              tags.map(({ key, value }) => ({ Key: key, Value: value })),
              signal,
            )
          : await createDistribution(endpoint, request, signal);
      } else {
        await updateDistribution(endpoint, edit.id, edit.etag, config, signal);
        destination = edit;
      }
      if (signal.aborted) return;
      retireReads(destination.id, destination.arn);
      flash.handOver(distributionPath(destination.id), [
        {
          type: 'success',
          content: (
            <>
              {creating ? 'Created' : 'Updated'} distribution <NameText name={destination.id} /> in your local emulator.
            </>
          ),
        },
      ]);
    } catch (error) {
      if (!signal.aborted) handleFailure(failureOf(error, operation));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) {
        setPending(false);
        announce('');
      }
    }
  }

  const settingsProps = {
    draft: draft.settings,
    errors: validation?.settings ?? {},
    onChange: (value: Draft['settings']) => change('settings', value),
  };

  return (
    <>
      {announcement}
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={<DistributionFormHeader id={edit?.id} showEditGuidance={!conflict && !blocked} />}
          errorText={invalid ? feedback : undefined}
          actions={
            <SpaceBetween size="xs">
              {showUnchangedReason && (
                <Box textAlign="right" color="text-body-secondary" nativeAttributes={{ id: unchangedReasonId }}>
                  No changes to save.
                </Box>
              )}
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  formAction="none"
                  variant="link"
                  disabled={pending}
                  onClick={() => {
                    if (dirty) setDiscard('leave');
                    else leave();
                  }}
                >
                  Cancel
                </Button>
                {conflict && edit !== undefined && (
                  <Button formAction="none" onClick={handleReload}>
                    Reload distribution
                  </Button>
                )}
                <Button
                  formAction="submit"
                  variant="primary"
                  loading={pending}
                  loadingText="Saving…"
                  disabled={conflict || blocked || unchangedEdit}
                  disabledReason={blocked ? `${operation} is not implemented by the emulator.` : undefined}
                  {...(showUnchangedReason && { ariaDescribedby: unchangedReasonId })}
                >
                  {edit === undefined ? 'Create distribution' : 'Save changes'}
                </Button>
              </SpaceBetween>
            </SpaceBetween>
          }
        >
          <div ref={fields} inert={pending}>
            <SpaceBetween size="l">
              <OriginsEditor
                draft={draft.origins}
                connection={connection}
                {...(validation && { errors: validation.origins })}
                onChange={(value) => change('origins', value)}
              />
              <OriginGroupsEditor
                draft={draft.groups}
                origins={draft.origins}
                {...(validation && { errors: validation.groups })}
                onChange={(value) => change('groups', value)}
              />
              <DefaultBehaviorEditor
                draft={draft.defaultBehavior}
                connection={connection}
                targets={targets}
                errors={validation?.defaultBehavior}
                onChange={(value) => change('defaultBehavior', value)}
              />
              <PathBehaviorsEditor
                draft={draft.pathBehaviors}
                connection={connection}
                targets={targets}
                errors={validation?.pathBehaviors}
                onChange={(value) => change('pathBehaviors', value)}
              />
              <GeneralSettingsEditor {...settingsProps} />
              <ViewerCertificateEditor {...settingsProps} connection={connection} />
              <SecurityAssociationsEditor {...settingsProps} connection={connection} />
              <GeoRestrictionsEditor {...settingsProps} />
              <LoggingEditor {...settingsProps} connection={connection} />
              <CustomErrorsEditor {...settingsProps} />
              {edit === undefined && (
                <Container header={<Header variant="h2">Tags - optional</Header>}>
                  <TagEditor
                    tags={draft.tags}
                    onChange={(rows) => change('tags', rows)}
                    errors={
                      validation && {
                        rows: validation.tags.errors.map((key, index) => {
                          const value = validation.tags.valueErrors[index];
                          return { ...(key && { key }), ...(value && { value }) };
                        }),
                        limit: validation.tags.limitError,
                      }
                    }
                  />
                </Container>
              )}
            </SpaceBetween>
          </div>
        </Form>
      </form>
      <DiscardDialog
        visible={discard !== undefined}
        onAnswer={(answer) => {
          setDiscard(undefined);
          if (answer !== 'discard') return;
          if (discard === 'reload') reloadNow();
          else leave();
        }}
      />
    </>
  );
}
