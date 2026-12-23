import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { ActionFeedback } from '../components/actions/action-feedback';
import { FORM_OPERATIONS } from '../form-api';
import { useSaveGraphqlApi, type ApiFormTarget } from '../form-queries';
import { createDraft, draftChanged, type AppSyncDraft } from '../forms/draft';
import { AppSyncFields, type AppSyncFieldsRef } from '../forms/fields';
import { validateDraft } from '../forms/validation';
import { CREATE_API_TITLE, GRAPHQL_APIS_PATH, GRAPHQL_APIS_TITLE, graphqlApiPath } from '../paths';

export function CreateApiPage({ connection }: ScreenPageProps) {
  useShowsResources(GRAPHQL_APIS_TITLE);
  return (
    <ContentLayout header={<Header variant="h1">{CREATE_API_TITLE}</Header>}>
      <ApiForm
        key={connection.engineOrigin}
        connection={connection}
        initial={createDraft()}
        target={{ mode: 'create' }}
      />
    </ContentLayout>
  );
}

export function ApiForm({
  connection,
  initial,
  target,
  context,
}: {
  connection: ScreenPageProps['connection'];
  initial: AppSyncDraft;
  target: ApiFormTarget;
  context?: ReactNode;
}) {
  const { mode } = target;
  const endpoint = connection.engineOrigin;
  const back = target.mode === 'edit' ? graphqlApiPath(target.id) : GRAPHQL_APIS_PATH;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const mutation = useSaveGraphqlApi();
  const unchangedId = useId();
  const inFlight = useRef(false);
  const fields = useRef<AppSyncFieldsRef>(null);
  const failureFeedback = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(initial);
  const [tried, setTried] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const changed = draftChanged(draft, initial);
  const unchanged = mode === 'edit' && !changed;
  const unavailable = failure?.kind === 'not-implemented';
  const validation = tried ? validateDraft(draft, initial, mode) : undefined;

  useEffect(() => {
    if (failure !== undefined) failureFeedback.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [failure]);

  function handleCancel() {
    if (inFlight.current) return;
    if (mode === 'create' && changed) setDiscard(true);
    else void navigate(back);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || endpoint === undefined || unchanged || unavailable || discard) return;

    const { firstInvalid } = validateDraft(draft, initial, mode);
    setTried(true);
    if (firstInvalid !== undefined) {
      fields.current?.focusField(firstInvalid);
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setFailure(undefined);
    try {
      const id = await mutation.run({ target, endpoint, draft, signal });
      if (signal.aborted) return;
      mutation.invalidate(id, target.mode === 'edit' ? target.arn : undefined);
      flash.handOver(id === undefined ? GRAPHQL_APIS_PATH : graphqlApiPath(id), [
        {
          type: 'success',
          content:
            target.mode === 'create' ? (
              <>
                GraphQL API <NameText name={draft.name} /> created.
              </>
            ) : (
              <>
                GraphQL API <NameText name={target.id} /> updated.
              </>
            ),
        },
      ]);
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, FORM_OPERATIONS[mode]));
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs" alignItems="center">
            {unchanged && (
              <Box id={unchangedId} color="text-body-secondary">
                No changes to save.
              </Box>
            )}
            <Button variant="link" formAction="none" disabled={mutation.pending} onClick={handleCancel}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={mutation.pending}
              loadingText={mode === 'create' ? 'Creating GraphQL API' : 'Saving changes'}
              disabled={endpoint === undefined || unchanged || unavailable}
              {...(unchanged ? { ariaDescribedby: unchangedId } : {})}
            >
              {mode === 'create' ? CREATE_API_TITLE : 'Save changes'}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {context}
          <AppSyncFields
            ref={fields}
            mode={mode}
            connection={connection}
            initial={initial}
            value={draft}
            pending={mutation.pending}
            validation={validation}
            onChange={setDraft}
          />
          {failure && (
            <div ref={failureFeedback}>
              <ActionFeedback failure={failure} />
            </div>
          )}
        </SpaceBetween>
      </Form>
      {mode === 'create' && (
        <DiscardDialog
          visible={discard}
          onAnswer={(answer) => {
            setDiscard(false);
            if (answer === 'discard') void navigate(back);
          }}
        />
      )}
    </form>
  );
}
