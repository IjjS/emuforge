import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { AccountLimits } from '../components/account-limits';
import { ConsumersSection } from '../components/consumers-section';
import {
  EncryptionActions,
  encryptionUnavailableReason,
  type EncryptionAction,
  type EncryptionFailures,
} from '../components/encryption-actions';
import { EncryptionKeyDialog, StopEncryptionDialog } from '../components/encryption-dialog';
import { MetricsDialog } from '../components/metrics-dialog';
import { DeletePolicyDialog, PolicyEditor } from '../components/policy-dialogs';
import { PolicySection } from '../components/policy-section';
import { PutRecordDialog } from '../components/put-record-dialog';
import { PutRecordsDialog } from '../components/put-records-dialog';
import { RecordSizeDialog } from '../components/record-size-dialog';
import { ReshardDialog } from '../components/reshard-dialog';
import { RecordsSection } from '../components/records-section';
import { ShardsTable } from '../components/shards-table';
import { StreamActions } from '../components/stream-actions';
import { StreamDetails, StreamReadFailure } from '../components/stream-details';
import { TagsTable } from '../components/tags-table';
import { WarmDialog } from '../components/warm-dialog';
import { useConsumerListing } from '../consumer-queries';
import { isActive, isInBetween, isReady } from '../format';
import { useAccountLimits } from '../limits-queries';
import { isStreamName, STREAMS_PATH, streamName } from '../paths';
import { useStream } from '../queries';
import { isMissingPutResult, type PutBatchEntry } from '../records-api';
import type { ReshardAction } from '../reshard-api';
import { reshardUnavailableReason } from '../shard-choices';
import { settingUnavailableReason, type StreamSetting } from '../settings-state';
import { useShardListing, useStreamTags } from '../stream-queries';
import { isMissingKinesisResource } from '../streams-api';
import { usePolicyChanges } from './policy-changes';
import { useSettingsChanges, useStreamPropertyEdits } from './settings-changes';

type SettingEdit =
  | { setting: 'recordSize'; arn: string; initial: number }
  | { setting: 'metrics'; arn: string }
  | { setting: 'warm'; arn: string; initial: number };

type EncryptionEdit = { action: EncryptionAction; arn: string; reference: string | undefined };

function NotFound() {
  const follow = useFollow();
  return (
    <Container>
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="s">
          <Box variant="strong">Stream not found</Box>
          <Link href={STREAMS_PATH} onFollow={follow}>
            Streams
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

function StreamView({ connection, name }: { connection: AreaConnection; name: string }) {
  const endpoint = connection.engineOrigin;
  const reading = useStream(endpoint, name);
  const validName = isStreamName(name);
  const limits = useAccountLimits(endpoint, validName);
  const stream = reading.value?.found === true ? reading.value.stream : undefined;
  const [shardGeneration, setShardGeneration] = useState(0);
  const [recordShardGeneration, setRecordShardGeneration] = useState(0);
  const [resharding, setResharding] = useState(false);
  const [tagGeneration, setTagGeneration] = useState(0);
  const [previousStatus, setPreviousStatus] = useState(stream?.status);
  const status = stream?.status;
  const [lastRead, setLastRead] = useState(reading.value);
  if (!reading.loading && lastRead !== reading.value) setLastRead(reading.value);
  // Keep the stream sections mounted while refreshing after deregistration or resharding.
  const [keepSummary, setKeepSummary] = useState(false);
  if (!reading.loading && keepSummary) setKeepSummary(false);
  const recordsRead = reading.loading ? lastRead : reading.value;
  const displayedRead = keepSummary ? recordsRead : reading.value;
  const recordsStream = recordsRead?.found === true ? recordsRead.stream : undefined;
  const displayedStream = displayedRead?.found === true ? displayedRead.stream : undefined;
  const [encryption, setEncryption] = useState<EncryptionEdit>();
  const [encryptionFailures, setEncryptionFailures] = useState<EncryptionFailures>({});
  const [edit, setEdit] = useState<SettingEdit>();
  const [settingFailures, setSettingFailures] = useState<Partial<Record<StreamSetting, RequestFailure>>>({});
  const [missingRefusal, setMissingRefusal] = useState<RequestFailure>();
  const [reshard, setReshard] = useState<ReshardAction>();
  const [reshardUnavailable, setReshardUnavailable] = useState<Partial<Record<ReshardAction, boolean>>>({});
  const [putOpen, setPutOpen] = useState<'single' | 'batch'>();
  const [putUnavailable, setPutUnavailable] = useState(false);
  const [batchUnavailable, setBatchUnavailable] = useState(false);
  const [putResults, setPutResults] = useState<PutBatchEntry[]>();

  if (status !== undefined && status !== previousStatus) {
    setPreviousStatus(status);
    if (isInBetween(previousStatus) && isActive(status)) {
      limits.refresh();
      if (resharding) setRecordShardGeneration((current) => current + 1);
    }
    if (stream !== undefined && isInBetween(previousStatus) && !isInBetween(status)) {
      // Newly enabled shards already start their first read. Only reset a listing that was enabled.
      if (isReady(previousStatus)) setShardGeneration((current) => current + 1);
      setTagGeneration((current) => current + 1);
    }
  }

  if (resharding && isActive(status)) setResharding(false);

  const shards = useShardListing(endpoint, name, displayedRead, shardGeneration);
  const tags = useStreamTags(endpoint, name, displayedRead, tagGeneration);
  const consumers = useConsumerListing(endpoint, name, recordsStream?.arn, isReady(recordsStream?.status), 0);
  const flash = usePageFlash();
  const retireReshardFlash = useRef<() => void>(undefined);
  const retirePutFlash = useRef<() => void>(undefined);
  useEffect(
    () => () => {
      retireReshardFlash.current?.();
      retirePutFlash.current?.();
    },
    [],
  );

  function refreshTags() {
    setTagGeneration((current) => current + 1);
  }

  function refreshStream() {
    reading.refresh();
    setShardGeneration((current) => current + 1);
    refreshTags();
    consumers.refresh();
  }

  const settings = useSettingsChanges(name, refreshStream);
  const propertyEdits = useStreamPropertyEdits(stream);
  const policy = usePolicyChanges({
    endpoint,
    stream,
    lastArn: recordsStream?.arn,
    summaryLoading: reading.loading,
    refreshSummary: reading.refresh,
    onMissingRefusal: setMissingRefusal,
    onSaved: settings.onSaved,
  });

  function refresh() {
    refreshStream();
    policy.read.refresh();
  }

  const encryptionReason = encryptionUnavailableReason(stream);
  const currentReference = stream?.encryptionType === 'KMS' ? stream.keyId : undefined;
  const streamMissing = reading.value?.found === false;
  if (streamMissing) {
    if (encryption !== undefined) setEncryption(undefined);
    if (edit !== undefined) setEdit(undefined);
    if (reshard !== undefined) setReshard(undefined);
    if (policy.edit !== undefined) policy.dismiss();
  }

  function handleOpenSetting(setting: StreamSetting) {
    if (stream === undefined || !stream.arn || settingUnavailableReason(setting, stream) !== undefined) return;
    const { arn, maxRecordSizeInKiB, warmThroughput } = stream;
    setMissingRefusal(undefined);
    if (setting === 'metrics') setEdit({ setting, arn });
    if (setting === 'recordSize' && maxRecordSizeInKiB !== undefined) {
      setEdit({ setting, arn, initial: maxRecordSizeInKiB });
    }
    if (setting === 'warm' && warmThroughput?.target !== undefined) {
      setEdit({ setting, arn, initial: warmThroughput.target });
    }
  }

  function handleSettingFailure(failure: RequestFailure) {
    if (edit !== undefined && failure.kind === 'not-implemented') {
      setSettingFailures((current) => ({ ...current, [edit.setting]: failure }));
    }
    if (isMissingKinesisResource(failure)) setMissingRefusal(failure);
    settings.onFailure(failure);
  }

  function handleOpenEncryption(action: EncryptionAction) {
    if (!stream?.arn || encryptionReason !== undefined) return;
    setMissingRefusal(undefined);
    setEncryption({ action, arn: stream.arn, reference: currentReference });
  }

  function handleEncryptionFailure(failure: RequestFailure) {
    if (failure.kind === 'not-implemented') {
      const kind = encryption?.action === 'stop' ? 'stop' : 'key';
      setEncryptionFailures((current) => ({ ...current, [kind]: failure }));
    }
    if (isMissingKinesisResource(failure)) setMissingRefusal(failure);
    settings.onFailure(failure);
  }

  const missingItem =
    missingRefusal === undefined ? undefined : actionFailureItem(missingRefusal, missingRefusal.operation, endpoint);

  let content;
  if (reading.failure !== undefined) {
    content = (
      <Container>
        <StreamReadFailure failure={reading.failure} connection={connection} resource="stream" onRetry={refresh} />
      </Container>
    );
  } else if (reading.loading && displayedStream === undefined) {
    content = (
      <Container>
        <Box textAlign="center">
          <StatusIndicator type="loading">Loading stream</StatusIndicator>
        </Box>
      </Container>
    );
  } else if (displayedStream === undefined) {
    content = (
      <SpaceBetween size="s">
        {streamMissing && missingItem !== undefined && (
          <Alert type="error" header={missingItem.header}>
            {missingItem.content}
          </Alert>
        )}
        <NotFound />
      </SpaceBetween>
    );
  } else {
    content = (
      <StreamDetails
        stream={displayedStream}
        propertyEdits={propertyEdits}
        settingControls={{ failures: settingFailures, onOpen: handleOpenSetting }}
        encryptionActions={
          <EncryptionActions stream={displayedStream} failures={encryptionFailures} onOpen={handleOpenEncryption} />
        }
      />
    );
  }

  const otherSections = displayedStream !== undefined && (
    <SpaceBetween size="l">
      <ShardsTable
        connection={connection}
        ready={isReady(displayedStream.status)}
        listing={shards}
        status={stream?.status}
        mode={stream?.mode}
        unavailable={reshardUnavailable}
        onOpen={(action) => {
          if (!reshardUnavailable[action] && reshardUnavailableReason(status, stream?.mode) === undefined) {
            setReshard(action);
          }
        }}
      />
      <ConsumersSection
        connection={connection}
        streamName={name}
        status={displayedStream.status}
        listing={consumers}
        onDeregistered={(consumer) => {
          flash.show([{ type: 'success', content: `Consumer ${consumer} deregistered.` }]);
          setKeepSummary(true);
          consumers.refresh();
          reading.refresh();
        }}
      />
      <TagsTable connection={connection} state={tags} onRetry={refreshTags} />
    </SpaceBetween>
  );

  const policyDialog =
    policy.edit !== undefined && !streamMissing
      ? {
          endpoint,
          name,
          arn: policy.edit.arn,
          unavailableReason: policy.dialogReason,
          onFailure: policy.onFailure,
          onSaved: policy.onSaved,
          onDismiss: policy.dismiss,
        }
      : undefined;

  const encryptionDialog =
    encryption === undefined || streamMissing
      ? undefined
      : {
          name,
          connection,
          arn: encryption.arn,
          unavailableReason:
            encryptionReason ??
            (stream?.arn !== encryption.arn || currentReference !== encryption.reference
              ? 'Encryption settings changed. Reopen the dialog to edit the current settings.'
              : undefined),
          onSaved: (message: string) => {
            setMissingRefusal(undefined);
            setEncryption(undefined);
            settings.onSaved(message);
          },
          onFailure: handleEncryptionFailure,
          onDismiss: () => setEncryption(undefined),
        };

  let changeDialog;
  if (edit !== undefined && !streamMissing) {
    const reason = settingUnavailableReason(edit.setting, stream);
    const arnChanged = stream?.arn !== edit.arn;
    const dialog = {
      name,
      arn: edit.arn,
      onDismiss: () => setEdit(undefined),
      onSaved: (message: string) => {
        setMissingRefusal(undefined);
        setEdit(undefined);
        settings.onSaved(message);
      },
      onFailure: handleSettingFailure,
    };

    switch (edit.setting) {
      case 'recordSize':
        changeDialog = (
          <RecordSizeDialog
            {...dialog}
            endpoint={endpoint}
            size={edit.initial}
            unavailableReason={
              reason ??
              (arnChanged || stream?.maxRecordSizeInKiB !== edit.initial
                ? 'Largest record size changed. Reopen the dialog to edit the current size.'
                : undefined)
            }
          />
        );
        break;
      case 'metrics':
        changeDialog = (
          <MetricsDialog
            {...dialog}
            connection={connection}
            current={stream?.shardLevelMetrics}
            unavailableReason={
              reason ?? (arnChanged ? 'The stream changed. Reopen the dialog to edit the current metrics.' : undefined)
            }
            reading={reading.loading}
            readFailure={reading.failure}
            onRetry={refresh}
            onPartialSave={settings.onPartialSave}
          />
        );
        break;
      case 'warm':
        changeDialog = (
          <WarmDialog
            {...dialog}
            connection={connection}
            target={edit.initial}
            unavailableReason={
              reason ??
              (arnChanged || stream?.warmThroughput?.target !== edit.initial
                ? 'Target throughput changed. Reopen the dialog to edit the current target.'
                : undefined)
            }
            onLookupUnavailable={handleSettingFailure}
          />
        );
        break;
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <StreamActions
              stream={stream}
              connection={connection}
              tags={tags}
              propertyEdits={propertyEdits}
              flash={flash}
              refresh={refresh}
              refreshLimits={limits.refresh}
              accountLimits={<AccountLimits connection={connection} limits={limits} inDialog />}
              refreshing={reading.loading && lastRead?.found === true}
              refreshTags={refreshTags}
              onDeleted={(deleted) =>
                flash.handOver(STREAMS_PATH, [{ type: 'success', content: `Stream ${deleted} is being deleted.` }])
              }
            />
          }
        >
          <ValueText kind="name" value={name} none="Stream" />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {content}
        {validName && !streamMissing && <AccountLimits connection={connection} limits={limits} />}
        {recordsStream !== undefined && (
          <PolicySection
            connection={connection}
            policy={policy.read}
            failures={policy.failures}
            unavailableReason={policy.unavailableReason}
            onOpen={policy.open}
          />
        )}
        {otherSections}
        {recordsStream !== undefined && (
          <RecordsSection
            connection={connection}
            name={recordsStream.name}
            status={recordsStream.status}
            shardGeneration={recordShardGeneration}
            putUnavailable={putUnavailable}
            batchUnavailable={batchUnavailable}
            putResults={putResults}
            onOpenPut={() => setPutOpen('single')}
            onOpenBatch={() => setPutOpen('batch')}
          />
        )}
      </SpaceBetween>
      {encryptionDialog !== undefined && encryption?.action === 'stop' && encryption.reference !== undefined && (
        <StopEncryptionDialog {...encryptionDialog} reference={encryption.reference} />
      )}
      {encryptionDialog !== undefined && encryption?.action !== 'stop' && (
        <EncryptionKeyDialog
          {...encryptionDialog}
          reference={encryption?.reference}
          onLookupUnavailable={(failure) => setEncryptionFailures((current) => ({ ...current, key: failure }))}
        />
      )}
      {changeDialog}
      {policyDialog !== undefined && policy.edit?.action === 'Delete policy' && (
        <DeletePolicyDialog {...policyDialog} />
      )}
      {policyDialog !== undefined && policy.edit !== undefined && policy.edit.action !== 'Delete policy' && (
        <PolicyEditor {...policyDialog} title={policy.edit.action} initial={policy.edit.initial} />
      )}
      {reshard !== undefined && !streamMissing && (
        <ReshardDialog
          action={reshard}
          connection={connection}
          name={name}
          unavailableReason={reshardUnavailableReason(status, stream?.mode)}
          accountLimits={<AccountLimits connection={connection} limits={limits} inDialog />}
          onSaved={(message) => {
            setReshard(undefined);
            setKeepSummary(true);
            setResharding(true);
            setRecordShardGeneration((current) => current + 1);
            flash.show([{ type: 'success', content: message }], (retire) => {
              retireReshardFlash.current = retire;
            });
            refreshStream();
            limits.refresh();
          }}
          onFailure={(failure) => {
            if (failure.kind === 'not-implemented') {
              setReshardUnavailable((current) => ({ ...current, [reshard]: true }));
            }
          }}
          onDismiss={() => setReshard(undefined)}
        />
      )}
      {putOpen === 'single' && (
        <PutRecordDialog
          connection={connection}
          name={name}
          ready={recordsStream !== undefined && isReady(recordsStream.status)}
          onPut={(message) => {
            setPutOpen(undefined);
            flash.show([{ type: 'success', content: message }], (retire) => {
              retirePutFlash.current = retire;
            });
          }}
          onUnavailable={() => setPutUnavailable(true)}
          onDismiss={() => setPutOpen(undefined)}
        />
      )}
      {putOpen === 'batch' && (
        <PutRecordsDialog
          connection={connection}
          name={name}
          ready={recordsStream !== undefined && isReady(recordsStream.status)}
          onPut={({ entries, failedCount }) => {
            setPutOpen(undefined);
            setPutResults(entries);
            const noun = entries.length === 1 ? 'record' : 'records';
            const missingCount = entries.filter(isMissingPutResult).length;
            const warn =
              (failedCount ?? 0) > 0 ||
              missingCount > 0 ||
              entries.some((entry) => entry.errorCode || entry.errorMessage);
            const summary = `${entries.length} ${noun} submitted. Failed records: ${failedCount ?? 'Not reported'}.`;
            const missingSubject = missingCount === 1 ? 'record has' : 'records have';
            flash.show(
              [
                {
                  type: warn ? 'warning' : 'success',
                  content:
                    missingCount === 0
                      ? summary
                      : `${summary} ${missingCount} ${missingSubject} no result. See Put results.`,
                },
              ],
              (retire) => {
                retirePutFlash.current = retire;
              },
            );
          }}
          onUnavailable={() => setBatchUnavailable(true)}
          onDismiss={() => setPutOpen(undefined)}
        />
      )}
    </ContentLayout>
  );
}

export function StreamPage({ connection }: ScreenPageProps) {
  useShowsResources('streams');
  const [query] = useSearchParams();
  const name = streamName(query);
  return <StreamView key={JSON.stringify([connection.engineOrigin, name])} connection={connection} name={name} />;
}
