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
import { useRef, useState, type ComponentType, type ReactNode } from 'react';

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
import { DETAIL_OPERATIONS } from '../actions/api';
import { DetailActionDialog, type DetailAction } from '../actions/detail-action-dialog';
import { DistributionMonitoring, DistributionTags } from '../actions/detail-sections';
import {
  useDistributionMonitoring,
  useDistributionTags,
  useRetireActionReads,
  type ChangedSection,
} from '../actions/queries';
import type { DistributionRead } from '../api';
import { CloudFrontReadFailure } from '../list/read-failure';
import { DISTRIBUTIONS_PATH, editDistributionPath, invalidationsPath } from '../paths';
import { useDistribution } from '../queries';
import { DistributionConfiguration } from './configuration';
import {
  deleteDistribution,
  DELETE_DISTRIBUTION,
  isDistributionNotDisabled,
  isDistributionVersionConflict,
} from './delete-api';
import { useRetireDistributionReads } from './delete-queries';
import { distributionModeReason, MANAGE_WITH_API, VERSION_CHANGED } from './messages';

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
        minColumnWidth={200}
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
          { label: 'ETag', value: <CopyValue label="ETag" kind="name" value={etag} none="-" /> },
          {
            label: 'Caller reference',
            value: <CopyValue label="caller reference" kind="name" value={config?.CallerReference} none="-" />,
          },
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
  const retireReads = useRetireDistributionReads();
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
  const [retainedReading, setRetainedReading] = useState<FoundDistribution>();
  const sectionsReading = reading ?? (read.loading ? retainedReading : undefined);
  const arn = sectionsReading?.distribution.ARN;
  const tags = useDistributionTags(endpoint, arn);
  const monitoring = useDistributionMonitoring(endpoint, sectionsReading === undefined ? undefined : id);
  const retireActionReads = useRetireActionReads();
  const [action, setAction] = useState<DetailAction>();
  const [unavailable, setUnavailable] = useState<ReadonlySet<string>>(() => new Set());
  const aliasUnavailable = unavailable.has(DETAIL_OPERATIONS.associateAlias)
    ? 'AssociateAlias is not implemented by the emulator.'
    : undefined;

  const config = reading?.distribution.DistributionConfig;
  const modeReason = distributionModeReason(config);
  const enabled = config?.Enabled;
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
    setRetainedReading(undefined);
    tags.refresh();
    monitoring.refresh();
    read.refresh();
  }

  function handleActionAccepted(section: ChangedSection, message: ReactNode) {
    setAction(undefined);
    flash.show([{ type: 'success', content: message }]);
    // The changed section can settle while the parent is still being read. Keep its query mounted.
    setRetainedReading(sectionsReading);
    retireActionReads(id, arn, section);
    if (section === 'tags') tags.refresh();
    if (section === 'monitoring') monitoring.refresh();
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
              {reading?.standard && (
                <Button href={editDistributionPath(id)} onFollow={follow} disabled={pending}>
                  Edit
                </Button>
              )}
              {reading !== undefined && (
                <Button href={invalidationsPath(id)} onFollow={follow} disabled={pending}>
                  Invalidations
                </Button>
              )}
              {auxiliary !== undefined && AdditionalActions !== undefined && <AdditionalActions {...auxiliary} />}
              {sectionsReading?.standard && (
                <Button
                  disabled={aliasUnavailable !== undefined}
                  disabledReason={aliasUnavailable}
                  onClick={() => setAction({ kind: 'associate-alias' })}
                >
                  Associate alias
                </Button>
              )}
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
      <SpaceBetween size="l">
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
              <Alert type="info">
                <div>{MANAGE_WITH_API}</div>
                {modeReason && <div>{modeReason}</div>}
              </Alert>
            ) : (
              deleteBlocked && (
                <Alert type="info">
                  <span>{deleteBlocked}</span>
                  {deleteBlocked === DISABLE_FIRST && (
                    <>
                      {' '}
                      <Link href={editDistributionPath(id)} onFollow={follow}>
                        Edit distribution
                      </Link>
                    </>
                  )}
                </Alert>
              )
            )}
            <DistributionIdentity distribution={reading.distribution} etag={reading.etag} />
          </SpaceBetween>
        )}
        {sectionsReading !== undefined && (
          <DistributionTags
            arn={arn}
            read={tags}
            connection={connection}
            writable={sectionsReading.standard}
            unavailable={unavailable}
            onAction={setAction}
          />
        )}
        {sectionsReading !== undefined && (
          <DistributionMonitoring
            read={monitoring}
            connection={connection}
            writable={sectionsReading.standard}
            unavailable={unavailable}
            onAction={setAction}
          />
        )}
        {reading !== undefined && <DistributionConfiguration distribution={reading.distribution} />}
        {auxiliary !== undefined && AuxiliarySections !== undefined && <AuxiliarySections {...auxiliary} />}
      </SpaceBetween>
      {action !== undefined && (
        <DetailActionDialog
          action={action}
          id={id}
          arn={arn}
          endpoint={endpoint}
          tags={tags.value ?? []}
          onDismiss={() => setAction(undefined)}
          onUnsupported={(operation) => setUnavailable((current) => new Set([...current, operation]))}
          onAccepted={handleActionAccepted}
        />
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
