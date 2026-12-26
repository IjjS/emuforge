import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState, type ReactNode } from 'react';

import { reportedNotImplementedMessage, reportedServiceCode } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { Code, ReadFailure, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import type { FunctionUrl, LambdaFunction } from '../api';
import { useReportEditor } from '../configuration-drafts';
import { type useFunctionTags, useReadAgain } from '../queries';
import type { FunctionStatus } from './function-status';
import { architecturesText, lastModifiedText, NONE, runtimeText } from '../format';
import { TagDialog, type TagAction } from './tag-dialog';

// The sections of a function's page (issue 84, requirement R5.3, R5.5): "Function overview" and, under the tab
// "Code", "Runtime settings", in the console's words (`studio/references/console/lambda/function-detail.yaml`).
// Every value is the emulator's, rendered as text, each as the kind of value it is (issue 467, requirement R6): it
// breaks the area's one way. The ARN and the URL carry a copy control (issue 467, R5).

/** The status line of a function's page (R5.2): Cloudscape's status indicator, then the reason as free text. */
export function FunctionStatusLine({ status }: { status: FunctionStatus }) {
  return (
    <>
      <StatusIndicator type={status.type}>
        <ValueText kind="fixed" value={status.text} />
      </StatusIndicator>
      {status.reason !== undefined && (
        <>
          {' '}
          <ValueText kind="text" value={status.reason} />
        </>
      )}
    </>
  );
}

/** The narrowest column of "Function overview", in pixels, as Cloudscape's `minColumnWidth` takes it. */
const OVERVIEW_MIN_COLUMN_WIDTH = 300;

const FUNCTION_ARN = 'Function ARN';
const FUNCTION_URL = 'Function URL';

/**
 * "Function URL" (R5.3): the URL as text with its copy control, never a link; "-" for none; the reading's failure as a
 * status, without a control.
 */
function urlValue(url: FunctionUrl): ReactNode {
  switch (url.kind) {
    case 'url':
      return <CopyValue label={FUNCTION_URL} value={url.url} kind="address" none={NONE} />;
    case 'none':
      return NONE;
    case 'not-implemented':
      return <StatusIndicator type="info">Not implemented by the emulator</StatusIndicator>;
    case 'not-read':
      return <StatusIndicator type="warning">Not read</StatusIndicator>;
  }
}

/** "Function overview": "Description", "Last modified", "Function ARN", "Function URL" (R5.3). */
export function FunctionOverview({ fn }: { fn: LambdaFunction }) {
  return (
    <Container header={<Header variant="h2">Function overview</Header>}>
      <KeyValuePairs
        columns={2}
        // One column where two would leave an address less than a line of its parts (issue 467, R6): at 390 wide.
        minColumnWidth={OVERVIEW_MIN_COLUMN_WIDTH}
        items={[
          { label: 'Description', value: <ValueText kind="text" value={fn.description} none={NONE} /> },
          { label: 'Last modified', value: <ValueText kind="fixed" value={lastModifiedText(fn.lastModified)} /> },
          {
            label: FUNCTION_ARN,
            value: <CopyValue label={FUNCTION_ARN} value={fn.arn} kind="address" none={NONE} />,
          },
          { label: FUNCTION_URL, value: urlValue(fn.url) },
        ]}
      />
    </Container>
  );
}

/** "Runtime settings", read-only: "Runtime", "Handler", "Architecture" (R5.5). */
export function RuntimeSettings({ fn }: { fn: LambdaFunction }) {
  return (
    <Container header={<Header variant="h2">Runtime settings</Header>}>
      <KeyValuePairs
        columns={3}
        items={[
          { label: 'Runtime', value: <ValueText kind="fixed" value={runtimeText(fn.runtime)} /> },
          { label: 'Handler', value: <ValueText kind="name" value={fn.handler} none={NONE} /> },
          { label: 'Architecture', value: <ValueText kind="fixed" value={architecturesText(fn.architectures)} /> },
        ]}
      />
    </Container>
  );
}

/** The function's tags have their own reading and failure state. */
export function FunctionTags({
  reading,
  connection,
  name,
  arn,
  verified,
  unverifiedReason,
  session,
  onEditorChange,
  onEditorDismiss,
}: {
  reading: ReturnType<typeof useFunctionTags>;
  connection: AreaConnection;
  name: string;
  arn: string | undefined;
  verified: boolean;
  unverifiedReason?: string | undefined;
  /** The connection session a submission belongs to. */
  session: string | undefined;
  onEditorChange?: ((open: boolean) => void) | undefined;
  /** Told the section's heading when its editor is dismissed without a save. */
  onEditorDismiss?: ((heading: HTMLElement | null) => void) | undefined;
}) {
  const { tags, loading, failure, refresh } = reading;
  const endpoint = connection.engineOrigin;
  const [action, setAction] = useState<TagAction>();
  useReportEditor(action !== undefined, onEditorChange);
  const heading = useRef<HTMLSpanElement>(null);
  const flash = usePageFlash();
  const reread = useReadAgain(endpoint, name, true);
  const available = verified && !loading && failure === undefined;
  const state = failure === undefined ? undefined : readFailureState(failure, connection, 'tags');
  const code = failure === undefined || failure.kind === 'other' ? undefined : reportedServiceCode(failure);
  const message = failure?.kind === 'not-implemented' ? reportedNotImplementedMessage(failure) : undefined;
  const detail =
    failure === undefined || failure.kind === 'not-implemented' || failure.kind === 'access-denied' ? (
      state?.detail
    ) : (
      <>
        <Code>{failure.operation}</Code>
        {state?.detail === undefined ? null : <>. {state.detail}</>}
      </>
    );
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            arn !== undefined &&
            endpoint !== undefined && (
              <Button disabled={!available} onClick={() => setAction({ kind: 'add' })}>
                Add tag
              </Button>
            )
          }
        >
          <span ref={heading} tabIndex={-1}>
            Tags
          </span>
        </Header>
      }
    >
      {state !== undefined ? (
        <ReadFailure
          state={{
            ...state,
            detail:
              code === undefined && message === undefined ? (
                detail
              ) : (
                <>
                  {detail}
                  {code !== undefined && (
                    <>
                      {' '}
                      <Code>{code}</Code>.
                    </>
                  )}
                  {message !== undefined && <> {message}</>}
                </>
              ),
          }}
          onRetry={refresh}
        />
      ) : loading ? (
        <StatusIndicator type="loading">Loading tags</StatusIndicator>
      ) : tags.length === 0 ? (
        <Box>{NONE}</Box>
      ) : (
        <KeyValuePairs
          columns={2}
          items={tags.map(({ key, value }) => ({
            label: <ValueText kind="name" value={key} />,
            value: <ValueText kind="text" value={value} />,
            info: arn !== undefined && endpoint !== undefined && key !== '' && (
              <Button
                variant="inline-icon"
                iconName="remove"
                ariaLabel={`Remove tag ${key}`}
                disabled={!verified}
                onClick={() => setAction({ kind: 'remove', key })}
              />
            ),
          }))}
        />
      )}
      {action !== undefined && arn !== undefined && endpoint !== undefined && (
        <TagDialog
          action={action}
          arn={arn}
          name={name}
          endpoint={endpoint}
          tags={tags}
          available={available}
          session={session}
          result={connection.result}
          unavailableReason={unverifiedReason ?? (loading ? 'Loading tags' : state?.firstText)}
          onClose={() => {
            setAction(undefined);
            onEditorDismiss?.(heading.current);
          }}
          onSaved={(message) => {
            setAction(undefined);
            flash.show([{ type: 'success', content: message }]);
            refresh();
            void reread();
          }}
        />
      )}
    </Container>
  );
}
