import type { Distribution } from '@aws-sdk/client-cloudfront';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState, type ComponentType } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage, useAnnouncer } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import type { DistributionRead } from '../api';
import { CloudFrontReadFailure } from '../list/read-failure';
import { DISTRIBUTIONS_PATH } from '../paths';
import { useDistribution } from '../queries';
import { DistributionConfiguration } from './configuration';
import {
  deleteDistribution,
  DELETE_DISTRIBUTION,
  isDistributionNotDisabled,
  isDistributionVersionConflict,
} from './delete-api';
import { useRetireDeletedDistributionReads } from './delete-queries';

type FoundDistribution = Extract<DistributionRead, { found: true }>;

export interface DistributionAuxiliaryProps {
  id: string;
  connection: AreaConnection;
  reading: FoundDistribution;
}

interface DistributionPageProps extends ScreenPageProps {
  // Mounted only for a successful parent read. Refresh retires the old sections and their queries with that read.
  AuxiliarySections?: ComponentType<DistributionAuxiliaryProps>;
  AdditionalActions?: ComponentType<DistributionAuxiliaryProps>;
}

const DISABLE_FIRST = 'Disable this distribution before deleting it.';
const REFRESH_FIRST = 'Refresh to check the distribution before trying again.';
const MANAGE_WITH_API = 'Manage this configuration with the CloudFront API.';
const VERSION_CHANGED = 'The distribution changed. Reload it before saving or deleting.';

function enabledText(value: boolean | undefined) {
  if (value === undefined) return '-';
  return value ? 'Enabled' : 'Disabled';
}

function DistributionIdentity({ distribution, etag }: { distribution: Distribution; etag: string | undefined }) {
  const config = distribution.DistributionConfig;
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={3}
        items={[
          { label: 'ID', value: <CopyValue label="ID" kind="name" value={distribution.Id} none="-" /> },
          { label: 'ARN', value: <CopyValue label="ARN" value={distribution.ARN} none="-" /> },
          {
            label: 'Domain name',
            value: <CopyValue label="domain name" kind="name" value={distribution.DomainName} none="-" />,
          },
          { label: 'Status', value: <ValueText kind="fixed" value={distribution.Status} none="-" /> },
          { label: 'Enabled state', value: enabledText(config?.Enabled) },
          {
            label: 'Last modified',
            value: <ValueText kind="fixed" value={creationDateText(distribution.LastModifiedTime)} />,
          },
          { label: 'In-progress invalidation count', value: distribution.InProgressInvalidationBatches ?? '-' },
          { label: 'ETag', value: <ValueText kind="name" value={etag} none="-" /> },
          { label: 'Caller reference', value: <ValueText kind="name" value={config?.CallerReference} none="-" /> },
          { label: 'Connection mode', value: <ValueText kind="fixed" value={config?.ConnectionMode} none="-" /> },
          { label: 'Staging', value: enabledText(config?.Staging) },
        ]}
      />
    </Container>
  );
}

function deleteFeedback(failure: RequestFailure, endpoint: string): FlashItem {
  const item = actionFailureItem(failure, DELETE_DISTRIBUTION, endpoint);
  if (failure.kind === 'other') {
    const versionConflict = isDistributionVersionConflict(failure);
    const guidance = versionConflict ? VERSION_CHANGED : isDistributionNotDisabled(failure) ? REFRESH_FIRST : undefined;
    return {
      type: guidance === undefined ? 'error' : 'warning',
      header: 'Could not delete distribution.',
      content: (
        <SpaceBetween size="xxs">
          {guidance && <div>{guidance}</div>}
          <div>
            {DELETE_DISTRIBUTION} failed. <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
          </div>
        </SpaceBetween>
      ),
    };
  }
  switch (failure.kind) {
    case 'not-implemented':
      return item;
    case 'access-denied':
      return {
        ...item,
        header: 'Could not delete distribution.',
        content: (
          <>
            {item.header}. {item.content}
          </>
        ),
      };
    case 'engine-did-not-answer':
      return { ...item, content: 'DeleteDistribution failed. Reconnect to the engine and retry.' };
    case 'emulator-did-not-answer':
      return { ...item, content: <>DeleteDistribution failed. Start the local emulator and retry. {item.content}</> };
  }
}

function DistributionView({
  connection,
  id,
  AuxiliarySections,
  AdditionalActions,
}: Omit<DistributionPageProps, 'params'> & { id: string }) {
  const endpoint = connection.engineOrigin;
  const read = useDistribution(endpoint, id);
  const reading = read.value?.found ? read.value : undefined;
  const auxiliary = reading === undefined ? undefined : { id, connection, reading };
  const pageSignal = usePageSignal();
  const retireReads = useRetireDeletedDistributionReads();
  const follow = useFollow();
  const flash = usePageFlash();
  const [announcement, announce] = useAnnouncer();
  const inFlight = useRef(false);
  const retireFailure = useRef<() => void>(undefined);
  const [pending, setPending] = useState(false);
  const [confirmVersion, setConfirmVersion] = useState<string>();
  const [feedback, setFeedback] = useState<FlashItem>();
  const [deleteUnsupported, setDeleteUnsupported] = useState(false);
  const [requiresRefresh, setRequiresRefresh] = useState(false);

  const enabled = reading?.distribution.DistributionConfig?.Enabled;
  let deleteBlocked: string | undefined;
  if (deleteUnsupported) deleteBlocked = 'DeleteDistribution is not implemented by the emulator.';
  else if (enabled === true) deleteBlocked = DISABLE_FIRST;
  else if (enabled !== false || !reading?.etag) deleteBlocked = 'The enabled state and ETag are required for deletion.';
  else if (requiresRefresh) deleteBlocked = REFRESH_FIRST;
  const dialogFeedback = feedback && (
    <Alert type={feedback.type} header={feedback.header}>
      {feedback.content}
    </Alert>
  );

  function handleRefresh() {
    if (inFlight.current) return;
    setConfirmVersion(undefined);
    setFeedback(undefined);
    setRequiresRefresh(false);
    retireFailure.current?.();
    read.refresh();
  }

  async function handleDelete() {
    if (endpoint === undefined || confirmVersion === undefined || deleteBlocked || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFeedback(undefined);
    retireFailure.current?.();
    announce('Deleting…');
    const signal = pageSignal();
    try {
      await deleteDistribution(endpoint, id, confirmVersion, signal);
      if (signal.aborted) return;
      retireReads(id);
      flash.handOver(DISTRIBUTIONS_PATH, [
        {
          type: 'success',
          content: (
            <>
              Deleted distribution <NameText name={id} /> from your local emulator.
            </>
          ),
        },
      ]);
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, DELETE_DISTRIBUTION);
      const item = deleteFeedback(failure, endpoint);
      setDeleteUnsupported(failure.kind === 'not-implemented');
      setRequiresRefresh(isDistributionVersionConflict(failure) || isDistributionNotDisabled(failure));
      setFeedback(item);
      flash.show([{ ...item, announcedInDialog: true }], (retire) => {
        retireFailure.current = retire;
      });
    } finally {
      inFlight.current = false;
      if (!signal.aborted) {
        setPending(false);
        announce('');
      }
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                disabled={pending || read.failure?.kind === 'not-implemented'}
                onClick={handleRefresh}
              />
              {auxiliary !== undefined && AdditionalActions !== undefined && <AdditionalActions {...auxiliary} />}
              {reading?.standard && (
                <Button
                  disabled={deleteBlocked !== undefined || pending}
                  disabledReason={deleteBlocked}
                  onClick={() => {
                    setFeedback(undefined);
                    setConfirmVersion(reading.etag);
                  }}
                >
                  Delete
                </Button>
              )}
            </SpaceBetween>
          }
        >
          <NameText name={id} />
        </Header>
      }
    >
      {announcement}
      {reading === undefined ? (
        <Container>
          {read.value?.found === false ? (
            <SpaceBetween size="s">
              <Box>
                Distribution <NameText name={id} /> was not found in your local emulator.
              </Box>
              <Link href={DISTRIBUTIONS_PATH} onFollow={follow}>
                Go to Distributions
              </Link>
            </SpaceBetween>
          ) : read.failure === undefined ? (
            <StatusIndicator type="loading">Loading distribution…</StatusIndicator>
          ) : (
            <CloudFrontReadFailure
              failure={read.failure}
              connection={connection}
              resource="distribution"
              onRetry={handleRefresh}
            />
          )}
        </Container>
      ) : (
        <SpaceBetween size="l">
          {!reading.standard ? (
            <Alert type="info">{MANAGE_WITH_API}</Alert>
          ) : (
            deleteBlocked && <Alert type="info">{deleteBlocked}</Alert>
          )}
          <DistributionIdentity distribution={reading.distribution} etag={reading.etag} />
          <DistributionConfiguration distribution={reading.distribution} />
          {auxiliary !== undefined && AuxiliarySections !== undefined && <AuxiliarySections {...auxiliary} />}
        </SpaceBetween>
      )}
      <ConfirmNameDialog
        visible={confirmVersion !== undefined}
        header="Delete distribution"
        body={
          <>
            Delete distribution <NameText name={id} /> from your local emulator?
          </>
        }
        label={`Type ${id} to confirm.`}
        name={id}
        action="Delete"
        pending={pending}
        unavailable={
          deleteBlocked === undefined ? undefined : (dialogFeedback ?? <Alert type="info">{deleteBlocked}</Alert>)
        }
        feedback={deleteBlocked === undefined ? dialogFeedback : undefined}
        onConfirm={() => void handleDelete()}
        onDismiss={() => {
          if (!inFlight.current) setConfirmVersion(undefined);
        }}
      />
    </ContentLayout>
  );
}

export function DistributionPage({ params, ...props }: DistributionPageProps) {
  useShowsResources('distributions');
  const id = params.id ?? '';
  return <DistributionView key={JSON.stringify([id, props.connection.engineOrigin])} id={id} {...props} />;
}
