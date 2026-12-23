import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useLoadedPageTitle, useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { ACTION_OPERATIONS } from '../actions-api';
import { useApiTags, useGraphqlApiAction, type GraphqlApiAction } from '../actions-queries';
import { ActionFeedback } from '../components/actions/action-feedback';
import { ApiTags, TAG_LIMIT } from '../components/actions/api-tags';
import { DeleteApiDialog } from '../components/actions/delete-api-dialog';
import { RemoveTagDialog, SaveTagDialog } from '../components/actions/tag-dialogs';
import { GraphqlApiDetails } from '../components/read-details';
import { AppSyncReadFailure, MissingGraphqlApi } from '../components/read-failure';
import { editApiPath, GRAPHQL_APIS_PATH, GRAPHQL_APIS_TITLE } from '../paths';
import { useGraphqlApi } from '../queries';

type Dialog =
  | { kind: 'delete'; name: string | undefined }
  | { kind: 'saveTag'; arn: string; initial?: TagRow }
  | { kind: 'removeTag'; arn: string; key: string };

export function ApiDetailPage({ connection, params }: ScreenPageProps) {
  useShowsResources(GRAPHQL_APIS_TITLE);
  const id = params.api_id ?? '';
  return <ApiVisit key={JSON.stringify([connection.engineOrigin, id])} connection={connection} id={id} />;
}

function ApiVisit({ connection, id }: { connection: ScreenPageProps['connection']; id: string }) {
  const endpoint = connection.engineOrigin;
  const reading = useGraphqlApi(endpoint, id);
  const api = reading.value?.found ? reading.value.api : undefined;
  const name = api?.name || undefined;
  useLoadedPageTitle(name);
  const arn = api?.arn || undefined;
  const [lastArn, setLastArn] = useState<string>();
  if (!reading.loading && arn !== lastArn) setLastArn(arn);
  // Start both refreshes together. The new API reply decides whether the ARN still belongs to this API.
  const tags = useApiTags(endpoint, reading.loading ? lastArn : arn);
  const tagMap = tags.value ?? {};
  const canTag = arn !== undefined && tags.fresh;

  const flash = usePageFlash();
  const follow = useFollow();
  const pageSignal = usePageSignal();
  const mutation = useGraphqlApiAction();
  const inFlight = useRef(false);
  const [dialog, setDialog] = useState<Dialog>();
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const [unavailable, setUnavailable] = useState<ReadonlySet<GraphqlApiAction['kind']>>(() => new Set());

  function handleRefresh() {
    reading.refresh();
    if (tags.failure?.kind !== 'not-implemented') tags.refresh();
  }

  function isBlocked(next: Dialog) {
    if (api === undefined || unavailable.has(next.kind)) return true;
    if (next.kind === 'delete') return false;
    if (!canTag || next.arn !== arn) return true;
    if (next.kind === 'removeTag') return !Object.hasOwn(tagMap, next.key);
    return next.initial === undefined
      ? Object.keys(tagMap).length >= TAG_LIMIT
      : !Object.hasOwn(tagMap, next.initial.key);
  }

  function handleOpen(next: Dialog) {
    if (inFlight.current || isBlocked(next)) return;
    setRefusal(undefined);
    setDialog(next);
  }

  function handleDismiss() {
    if (!inFlight.current) setDialog(undefined);
  }

  async function handleAction(action: GraphqlApiAction) {
    if (endpoint === undefined || dialog === undefined || inFlight.current || isBlocked(dialog)) return;
    const signal = pageSignal();
    inFlight.current = true;
    setRefusal(undefined);
    try {
      await mutation.run({ action, endpoint, id, signal });
      if (signal.aborted) return;
      mutation.invalidate(id, arn);
      setDialog(undefined);
      if (action.kind === 'delete') {
        flash.handOver(GRAPHQL_APIS_PATH, [
          {
            type: 'success',
            content: (
              <>
                GraphQL API <NameText name={id} /> deleted.
              </>
            ),
          },
        ]);
      } else {
        const key = action.kind === 'saveTag' ? action.tag.key : action.key;
        flash.show([
          {
            type: 'success',
            content: (
              <>
                Tag <NameText name={key} none="Empty" /> {action.kind === 'saveTag' ? 'saved' : 'removed'}.
              </>
            ),
          },
        ]);
        handleRefresh();
      }
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, ACTION_OPERATIONS[action.kind]);
      setRefusal({ failure: reason });
      if (reason.kind === 'not-implemented') setUnavailable((previous) => new Set([...previous, action.kind]));
    } finally {
      inFlight.current = false;
    }
  }

  const dialogState = {
    pending: mutation.pending,
    blocked: dialog === undefined || isBlocked(dialog),
    feedback: refusal && <ActionFeedback failure={refusal.failure} occurrence={refusal} />,
    onDismiss: handleDismiss,
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={
            <>
              API ID <CopyValue label="API ID" value={id} kind="name" />
            </>
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={handleRefresh}
                disabled={reading.failure?.kind === 'not-implemented' || mutation.pending}
              />
              {api && (
                <Button href={editApiPath(id)} onFollow={follow} disabled={mutation.pending}>
                  Edit
                </Button>
              )}
              {api && (
                <Button
                  disabled={mutation.pending || unavailable.has('delete')}
                  disabledReason={
                    unavailable.has('delete') ? 'Not implemented by the emulator (DeleteGraphqlApi).' : undefined
                  }
                  onClick={() => handleOpen({ kind: 'delete', name: api.name })}
                >
                  Delete
                </Button>
              )}
            </SpaceBetween>
          }
        >
          <NameText name={name ?? id} none="GraphQL API" />
        </Header>
      }
    >
      {api ? (
        <SpaceBetween size="l">
          <GraphqlApiDetails api={api} />
          <ApiTags
            arn={arn}
            reading={tags}
            connection={connection}
            pending={mutation.pending}
            saveUnavailable={unavailable.has('saveTag')}
            removeUnavailable={unavailable.has('removeTag')}
            onAdd={() => arn !== undefined && handleOpen({ kind: 'saveTag', arn })}
            onEdit={(initial) => arn !== undefined && handleOpen({ kind: 'saveTag', arn, initial })}
            onRemove={(key) => arn !== undefined && handleOpen({ kind: 'removeTag', arn, key })}
          />
        </SpaceBetween>
      ) : (
        <Container>
          {reading.loading && (
            <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
              <StatusIndicator type="loading">Loading GraphQL API</StatusIndicator>
            </Box>
          )}
          {reading.failure && (
            <AppSyncReadFailure
              failure={reading.failure}
              connection={connection}
              resource="GraphQL API"
              onRetry={handleRefresh}
            />
          )}
          {reading.value?.found === false && <MissingGraphqlApi id={id} />}
        </Container>
      )}
      {dialog?.kind === 'delete' && (
        <DeleteApiDialog
          {...dialogState}
          id={id}
          name={dialog.name}
          onConfirm={() => void handleAction({ kind: 'delete' })}
        />
      )}
      {dialog?.kind === 'saveTag' && (
        <SaveTagDialog
          {...dialogState}
          initial={dialog.initial}
          tags={tagMap}
          onConfirm={(tag) => void handleAction({ kind: 'saveTag', arn: dialog.arn, tag })}
        />
      )}
      {dialog?.kind === 'removeTag' && (
        <RemoveTagDialog
          {...dialogState}
          id={id}
          tagKey={dialog.key}
          onConfirm={() => void handleAction({ kind: 'removeTag', arn: dialog.arn, key: dialog.key })}
        />
      )}
    </ContentLayout>
  );
}
