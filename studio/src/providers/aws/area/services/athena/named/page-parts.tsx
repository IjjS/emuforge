import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { Fragment, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { identityFrom, listPath, NAMED_QUERIES_PATH, workGroupFrom } from '../paths';
import type { AthenaRead } from '../queries';
import { AthenaVisit } from '../shared/athena-visit';
import { AthenaReadFailure } from '../shared/read-failure';
import { useAthenaPage } from '../shared/visit';
import type { NamedQueryDetail } from './requests';
import { NAMED_QUERIES, NAMED_QUERIES_TITLE } from './titles';

/** Back to the queries of the group that the address names. */
function QueriesLink() {
  const follow = useFollow();
  const [query] = useSearchParams();
  return (
    <Link href={listPath(NAMED_QUERIES_PATH, workGroupFrom(query))} onFollow={follow}>
      {NAMED_QUERIES_TITLE}
    </Link>
  );
}

/** The query's place while there is nothing of it to show: it is read, or could not be. */
export function QueryPending({ failure, refresh }: Pick<AthenaRead<NamedQueryDetail>, 'failure' | 'refresh'>) {
  return (
    <Container>
      {failure === undefined ? (
        <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
          <StatusIndicator type="loading">Loading named query…</StatusIndicator>
        </Box>
      ) : (
        <SpaceBetween size="s" alignItems="center">
          <AthenaReadFailure failure={failure} things="named query" onRetry={refresh} />
          <QueriesLink />
        </SpaceBetween>
      )}
    </Container>
  );
}

function NoQueryNamed({ title }: { title: string }) {
  return (
    <SpaceBetween size="l">
      <Header variant="h1">{title}</Header>
      <Container>
        <SpaceBetween size="xs" alignItems="center">
          <Box>This address does not name a query.</Box>
          <QueriesLink />
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

interface QueryPageProps extends ScreenPageProps {
  /** The heading when the address names no query. */
  title: string;
  /** Mounted anew for every visit, so nothing of another query, group or target stays. */
  children: (id: string) => ReactNode;
}

function Subject({ id, children }: { id: string; children: QueryPageProps['children'] }) {
  const { visit } = useAthenaPage();
  return <Fragment key={visit.id}>{children(id)}</Fragment>;
}

/** A page about the one query its address names. */
export function QueryPage({ connection, params, title, children }: QueryPageProps) {
  useShowsResources(NAMED_QUERIES);
  const id = identityFrom(params);
  return (
    <AthenaVisit connection={connection}>
      {id === undefined ? <NoQueryNamed title={title} /> : <Subject id={id}>{children}</Subject>}
    </AthenaVisit>
  );
}
