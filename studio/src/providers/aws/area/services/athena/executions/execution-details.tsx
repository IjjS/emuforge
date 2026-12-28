import type { AthenaError, QueryExecutionStatus } from '@aws-sdk/client-athena';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import { itemPath, WORK_GROUPS_PATH } from '../paths';
import { bytesText } from './format';
import { OnDemand } from './on-demand';
import { hasDiagnostics, type ExecutionDetail } from './requests';
import { LiteralText, NoValue, Pairs, Returned, StateText, TimingPairs, WidePairs } from './values';

/** What few developers need of an execution, closed until asked for. Its values are read already and no secret. */
function Closed({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <ExpandableSection variant="container" headerText={title} headerDescription={description} headingTagOverride="h2">
      {children}
    </ExpandableSection>
  );
}

function DateValue({ date }: { date: Date | undefined }) {
  return <Returned value={date && creationDateText(date)} />;
}

function WorkGroupLink({ name }: { name: string | undefined }) {
  const follow = useFollow();
  if (!name) return <NoValue />;
  return (
    <Link href={itemPath(WORK_GROUPS_PATH, name)} onFollow={follow}>
      <NameText name={name} />
    </Link>
  );
}

export function Overview({ execution }: { execution: ExecutionDetail }) {
  const { Status: status, QueryExecutionContext: context, EngineVersion: engine } = execution;
  return (
    <Container header={<Header variant="h2">Overview</Header>}>
      <SpaceBetween size="l">
        <Pairs
          items={[
            { label: 'State', value: <StateText state={status?.State} none={<NoValue />} /> },
            { label: 'Submitted', value: <DateValue date={status?.SubmissionDateTime} /> },
            { label: 'Completed', value: <DateValue date={status?.CompletionDateTime} /> },
          ]}
        />
        <WidePairs
          items={[
            {
              label: 'Output location',
              value: (
                <CopyValue
                  label="Output location"
                  value={execution.ResultConfiguration?.OutputLocation}
                  none={<NoValue />}
                />
              ),
            },
            {
              label: 'Query execution ID',
              value: <CopyValue label="Query execution ID" kind="name" value={execution.QueryExecutionId} />,
            },
          ]}
        />
        <Pairs
          items={[
            { label: 'Work group', value: <WorkGroupLink name={execution.WorkGroup} /> },
            { label: 'Data catalog', value: <Returned value={context?.Catalog} kind="name" /> },
            { label: 'Database', value: <Returned value={context?.Database} kind="name" /> },
            { label: 'Statement type', value: <Returned value={execution.StatementType} /> },
            { label: 'Statement subtype', value: <Returned value={execution.SubstatementType} /> },
            { label: 'Selected engine version', value: <Returned value={engine?.SelectedEngineVersion} /> },
            { label: 'Effective engine version', value: <Returned value={engine?.EffectiveEngineVersion} /> },
          ]}
        />
      </SpaceBetween>
    </Container>
  );
}

const codeText = (code: number | undefined) => (code === undefined ? undefined : String(code));

function ErrorPairs({ error }: { error: AthenaError }) {
  return (
    <Pairs
      items={[
        { label: 'Emulator error category code', value: <Returned value={codeText(error.ErrorCategory)} /> },
        { label: 'Emulator error type code', value: <Returned value={codeText(error.ErrorType)} /> },
        { label: 'Retryable', value: <Returned value={error.Retryable} /> },
      ]}
    />
  );
}

/** The state's reason and the error's message can repeat the SQL, so they wait for a request of their own. */
export function Diagnostics({ status }: { status: QueryExecutionStatus }) {
  const [open, setOpen] = useState(false);
  const { StateChangeReason: reason, AthenaError: error } = status;
  const message = error?.ErrorMessage;
  const texts = (
    reason === message
      ? [{ label: 'State change reason and error message', text: reason }]
      : [
          { label: 'State change reason', text: reason },
          { label: 'Error message', text: message },
        ]
  ).filter((each): each is { label: string; text: string } => Boolean(each.text));
  if (!hasDiagnostics(status)) return null;
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            texts.length > 0 && (
              <Button ariaExpanded={open} onClick={() => setOpen(!open)}>
                {open ? 'Hide diagnostics' : 'Show diagnostics'}
              </Button>
            )
          }
        >
          Diagnostics
        </Header>
      }
    >
      <SpaceBetween size="m">
        {texts.length > 0 && !open && (
          <Box color="text-body-secondary">
            The messages can repeat parts of the SQL. They stay hidden until you show them.
          </Box>
        )}
        {open &&
          texts.map(({ label, text }) => (
            <div key={label}>
              <Box variant="awsui-key-label">{label}</Box>
              <LiteralText text={text} />
            </div>
          ))}
        {error !== undefined && <ErrorPairs error={error} />}
      </SpaceBetween>
    </Container>
  );
}

export function Sql({ sql, parameters }: { sql: string | undefined; parameters: readonly string[] | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <OnDemand
      title="SQL"
      what="SQL"
      closed="The SQL stays hidden until you show it."
      open={open}
      onToggle={setOpen}
      actions={
        sql && (
          <CopyToClipboard
            variant="button"
            textToCopy={sql}
            copyButtonText="Copy SQL"
            copySuccessText="SQL copied"
            copyErrorText="SQL could not be copied"
            popoverRenderWithPortal={false}
          />
        )
      }
    >
      <SpaceBetween size="m">
        {sql ? (
          <Box variant="code" display="block">
            <LiteralText text={sql} />
          </Box>
        ) : (
          <Returned value={sql} />
        )}
        {parameters !== undefined && parameters.length > 0 && (
          <Pairs
            items={parameters.map((parameter, at) => ({
              label: `Parameter ${String(at + 1)}`,
              value: <Returned value={parameter} kind="text" />,
            }))}
          />
        )}
      </SpaceBetween>
    </OnDemand>
  );
}

export function ResultSettings({ execution }: { execution: ExecutionDetail }) {
  const {
    ResultConfiguration: output,
    ManagedQueryResultsConfiguration: managed,
    ResultReuseConfiguration: reuse,
    QueryResultsS3AccessGrantsConfiguration: grants,
    Statistics: statistics,
  } = execution;
  const byAge = reuse?.ResultReuseByAgeConfiguration;
  return (
    <Closed title="Result settings" description="Encryption, access and result reuse, as returned.">
      <Pairs
        items={[
          { label: 'Encryption mode', value: <Returned value={output?.EncryptionConfiguration?.EncryptionOption} /> },
          {
            label: 'Encryption KMS key',
            value: <Returned value={output?.EncryptionConfiguration?.KmsKey} kind="address" />,
          },
          { label: 'Expected bucket owner', value: <Returned value={output?.ExpectedBucketOwner} /> },
          { label: 'Object ACL', value: <Returned value={output?.AclConfiguration?.S3AclOption} kind="name" /> },
          { label: 'Managed results', value: <Returned value={managed?.Enabled} /> },
          {
            label: 'Managed results KMS key',
            value: <Returned value={managed?.EncryptionConfiguration?.KmsKey} kind="address" />,
          },
          { label: 'Result reuse requested', value: <Returned value={byAge?.Enabled} /> },
          {
            label: 'Maximum result age',
            value: (
              <Returned
                value={byAge?.MaxAgeInMinutes === undefined ? undefined : `${String(byAge.MaxAgeInMinutes)} minutes`}
              />
            ),
          },
          {
            label: 'Previous result reused',
            value: <Returned value={statistics?.ResultReuseInformation?.ReusedPreviousResult} />,
          },
          ...(grants === undefined
            ? []
            : [
                { label: 'S3 access grants', value: <Returned value={grants.EnableS3AccessGrants} /> },
                {
                  label: 'Access grants authentication',
                  value: <Returned value={grants.AuthenticationType} kind="name" />,
                },
                { label: 'User level prefix', value: <Returned value={grants.CreateUserLevelPrefix} /> },
              ]),
        ]}
      />
    </Closed>
  );
}

export function ExecutionStatistics({ statistics }: { statistics: ExecutionDetail['Statistics'] }) {
  return (
    <Closed title="Execution statistics" description="Timings and data scanned, as returned.">
      {statistics === undefined ? (
        <NoValue />
      ) : (
        <SpaceBetween size="l">
          <TimingPairs timings={statistics} />
          <Pairs
            items={[
              { label: 'Data scanned', value: <Returned value={bytesText(statistics.DataScannedInBytes)} /> },
              { label: 'DPU count', value: <Returned value={statistics.DpuCount} /> },
            ]}
          />
          <WidePairs
            items={[
              {
                label: 'Data manifest location',
                value: (
                  <CopyValue
                    label="Data manifest location"
                    value={statistics.DataManifestLocation}
                    none={<NoValue />}
                  />
                ),
              },
            ]}
          />
        </SpaceBetween>
      )}
    </Closed>
  );
}
