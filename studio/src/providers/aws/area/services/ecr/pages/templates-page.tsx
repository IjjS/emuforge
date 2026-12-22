import type { RepositoryCreationTemplate } from '@aws-sdk/client-ecr';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { TemplateApplications, TemplateDate, TemplateValue } from '../components/template-value';
import { TemplateReadFailure } from '../template-feedback';
import { CREATE_TEMPLATE_PATH, templatePath } from '../template-paths';
import { useTemplatesListing } from '../template-queries';

const TITLE = 'Repository creation templates';

function TemplatePrefix({ prefix }: { prefix: string | undefined }) {
  const handleFollow = useFollow();
  return prefix ? (
    <Link href={templatePath(prefix)} onFollow={handleFollow}>
      <NameText name={prefix} />
    </Link>
  ) : (
    <TemplateValue kind="name" value={prefix} />
  );
}

const columns: TableProps.ColumnDefinition<RepositoryCreationTemplate>[] = [
  {
    id: 'prefix',
    header: 'Prefix',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ prefix }) => <TemplatePrefix prefix={prefix} />,
  },
  {
    id: 'description',
    header: 'Description',
    cell: ({ description }) => <TemplateValue value={description} />,
  },
  {
    id: 'applied-for',
    header: 'Applied for',
    cell: ({ appliedFor }) => <TemplateApplications values={appliedFor} />,
  },
  { id: 'updated', header: 'Updated at', cell: ({ updatedAt }) => <TemplateDate date={updatedAt} /> },
];

export function TemplatesPage({ connection }: ScreenPageProps) {
  useShowsResources('repository creation templates');
  const handleFollow = useFollow();
  const listing = useTemplatesListing(connection.engineOrigin);
  const emptyFirstPage = listing.currentPage === 1 && listing.items?.length === 0 && !listing.openEnd;
  const create = (
    <Button variant="primary" href={CREATE_TEMPLATE_PATH} onFollow={handleFollow}>
      Create template
    </Button>
  );

  return (
    <Table
      variant="full-page"
      items={listing.items ?? []}
      columnDefinitions={columns}
      ariaLabels={{ tableLabel: TITLE }}
      wrapLines
      loading={listing.loading}
      loadingText="Loading repository creation templates"
      header={
        <Header
          variant="awsui-h1-sticky"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={listing.refresh} />
              {create}
            </SpaceBetween>
          }
        >
          {TITLE}
        </Header>
      }
      pagination={
        !emptyFirstPage && (
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={listing.loading}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
          />
        )
      }
      empty={
        listing.failure ? (
          <TemplateReadFailure
            failure={listing.failure}
            resource="repository creation template list"
            onRetry={listing.refresh}
          />
        ) : (
          <Box textAlign="center">
            <SpaceBetween size="s">
              <Box variant="strong">
                {listing.pastEnd ? 'No more repository creation templates' : 'No repository creation templates'}
              </Box>
              {!listing.pastEnd && (
                <Link href={CREATE_TEMPLATE_PATH} onFollow={handleFollow}>
                  Create template
                </Link>
              )}
            </SpaceBetween>
          </Box>
        )
      }
    />
  );
}
