import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import type { ScreenParams } from '../../../screens';
import { identityFrom, listPath, PREPARED_STATEMENTS_PATH, workGroupFrom } from '../paths';
import { AthenaReadFailure } from '../shared/read-failure';
import { useAthenaPage } from '../shared/visit';
import { isStatementMissing, type StatementId } from './requests';

/** The way back to the statements of one group, or to the list as it opens when no group is known. */
export function StatementsLink({ workGroup }: { workGroup?: string }) {
  const follow = useFollow();
  return (
    <Link href={listPath(PREPARED_STATEMENTS_PATH, workGroup)} onFollow={follow}>
      Go to prepared statements
    </Link>
  );
}

interface AddressedStatementProps {
  params: ScreenParams;
  /** Mounted again on every visit, so nothing opened or entered is kept for another statement or group. */
  children: (statement: StatementId) => ReactNode;
}

/** The statement that the address names with its group. An address without either reads nothing and guesses nothing. */
export function AddressedStatement({ params, children }: AddressedStatementProps) {
  const { visit } = useAthenaPage();
  const { search } = useLocation();
  const StatementName = identityFrom(params);
  const WorkGroup = workGroupFrom(new URLSearchParams(search));
  if (StatementName && WorkGroup) {
    return <div key={visit.id}>{children({ StatementName, WorkGroup })}</div>;
  }
  return (
    <ContentLayout header={<Header variant="h1">Prepared statement</Header>}>
      <Container>
        <SpaceBetween size="s">
          <Box>
            {StatementName
              ? 'This address names no work group. Choose the work group in the list, then open the statement there.'
              : 'This address names no prepared statement.'}
          </Box>
          <StatementsLink {...(WorkGroup && { workGroup: WorkGroup })} />
        </SpaceBetween>
      </Container>
    </ContentLayout>
  );
}

interface StatementReadFailureProps {
  statement: StatementId;
  failure: RequestFailure;
  onRetry: () => void;
}

/** A failed read of one statement: that its group does not hold it, or why it could not be read. */
export function StatementReadFailure({ statement, failure, onRetry }: StatementReadFailureProps) {
  if (!isStatementMissing(failure)) {
    return <AthenaReadFailure failure={failure} things="prepared statement" onRetry={onRetry} />;
  }
  return (
    <SpaceBetween size="s">
      <Box variant="strong">Prepared statement not found.</Box>
      <Box>
        Work group <NameText name={statement.WorkGroup} /> holds no statement named{' '}
        <NameText name={statement.StatementName} />. Names are case-sensitive.
      </Box>
      <StatementsLink workGroup={statement.WorkGroup} />
    </SpaceBetween>
  );
}
