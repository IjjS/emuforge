import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { refusalMessage, UNREADABLE_ANSWER, type RequestFailure } from '../../../../../../lib/aws/request';
import { Code, CodeAndMessage } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { listPath, QUERY_EXECUTIONS_PATH } from '../paths';
import { useAthenaPage } from '../shared/visit';

/** What to do while nobody knows whether the query runs. */
function PerhapsAccepted({ workGroup }: { workGroup: string | undefined }) {
  const follow = useFollow();
  return (
    <div>
      The query may have been accepted. Check the{' '}
      <Link href={listPath(QUERY_EXECUTIONS_PATH, workGroup)} onFollow={follow}>
        query executions
      </Link>{' '}
      before you run it again.
    </div>
  );
}

interface LostAnswerProps {
  /** What to do about the one that did not answer. */
  start: string;
  workGroup: string | undefined;
  children: ReactNode;
}

/** No answer came from the emulator or the engine. */
function LostAnswer({ start, workGroup, children }: LostAnswerProps) {
  const follow = useFollow();
  return (
    <SpaceBetween size="xs">
      <div>{children}</div>
      <div>{start}</div>
      <PerhapsAccepted workGroup={workGroup} />
      <Link href="/" onFollow={follow}>
        Connection status
      </Link>
    </SpaceBetween>
  );
}

function Reason({ failure, workGroup }: RunRefusalProps) {
  const { engineOrigin = '' } = useAthenaPage().connection;
  switch (failure.kind) {
    case 'not-implemented':
      return `The emulator answered 501 Not Implemented for ${failure.operation}, so Studio cannot run queries.`;
    case 'access-denied':
      return `Access denied. ${failure.operation} was refused: ${failure.message}`;
    case 'emulator-did-not-answer':
      return (
        <LostAnswer start="Start the emulator." workGroup={workGroup}>
          The emulator did not answer. {failure.message}
        </LostAnswer>
      );
    case 'engine-did-not-answer':
      return (
        <LostAnswer start="Start the EmuForge engine." workGroup={workGroup}>
          The EmuForge engine at <Code>{engineOrigin}</Code> did not answer.
        </LostAnswer>
      );
    case 'other': {
      const reason = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
      if (failure.code !== UNREADABLE_ANSWER) return reason;
      // The emulator did answer, with a success that does not say which execution it started.
      return (
        <SpaceBetween size="xs">
          <div>{reason}</div>
          <PerhapsAccepted workGroup={workGroup} />
        </SpaceBetween>
      );
    }
  }
}

interface RunRefusalProps {
  failure: RequestFailure;
  workGroup: string | undefined;
}

/**
 * Why a run was refused. The reason can repeat the SQL, so it is only here: in no live region, no alert role and no
 * flash. Cloudscape's `Alert` is a plain group. Keep it out of a form field's error, which is announced.
 */
export function RunRefusal({ failure, workGroup }: RunRefusalProps) {
  const unavailable = failure.kind === 'not-implemented';
  return (
    <Alert
      type={unavailable ? 'info' : 'error'}
      header={unavailable ? 'Not implemented by the emulator' : 'Run query failed.'}
    >
      <Box color="inherit" nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}>
        <Reason failure={failure} workGroup={workGroup} />
      </Box>
    </Alert>
  );
}
