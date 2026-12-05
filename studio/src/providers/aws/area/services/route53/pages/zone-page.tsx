import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageHelp } from '../../../components/page-help';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { RecordActions } from '../components/record-actions';
import { RecordsTable } from '../components/records-table';
import { TagsActions } from '../components/tags-actions';
import { TagsTable } from '../components/tags-table';
import { ZoneActions } from '../components/zone-actions';
import { ZoneDetails, ZoneReadFailure } from '../components/zone-details';
import { isHostedZoneId, ZONES_PATH } from '../paths';
import { useHostedZone } from '../queries';
import type { RecordRow } from '../records-api';
import { useRecordListing, useZoneTags } from '../zone-queries';

function NotFound({ id }: { id: string }) {
  const follow = useFollow();
  return (
    <ContentLayout header={<Header variant="h1">Hosted zone not found</Header>}>
      <Container>
        <SpaceBetween size="s">
          <Box>
            The emulator holds no hosted zone with the ID <ValueText kind="name" value={id} />.
          </Box>
          <Button href={ZONES_PATH} onFollow={follow}>
            Go to Hosted zones
          </Button>
        </SpaceBetween>
      </Container>
    </ContentLayout>
  );
}

function ZoneView({ connection, id }: { connection: AreaConnection; id: string }) {
  const openHelp = usePageHelp();
  const endpoint = connection.engineOrigin;
  const reading = useHostedZone(endpoint, id);
  const notFound = reading.value?.found === false;
  const zone = reading.value?.found === true ? reading.value.zone : undefined;
  const records = useRecordListing(endpoint, id, !notFound);
  const tags = useZoneTags(endpoint, id, !notFound);
  const [selected, setSelected] = useState<RecordRow>();
  const [readFinished, setReadFinished] = useState(false);
  if (!reading.loading && !readFinished) setReadFinished(true);

  function refreshRecords() {
    setSelected(undefined);
    records.refresh();
  }

  function refresh() {
    reading.refresh();
    refreshRecords();
    tags.refresh();
  }

  if (notFound) return <NotFound id={id} />;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          info={
            <Link variant="info" ariaLabel="Info" onFollow={() => openHelp()}>
              Info
            </Link>
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={refresh} />
              <ZoneActions zone={zone} connection={connection} onChanged={reading.refresh} />
            </SpaceBetween>
          }
        >
          <NameText name={zone?.name ?? id} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {zone === undefined ? (
          <Container header={<Header variant="h2">Details</Header>}>
            {reading.failure === undefined ? (
              <Box textAlign="center">
                <StatusIndicator type="loading">Loading hosted zone</StatusIndicator>
              </Box>
            ) : (
              <ZoneReadFailure
                failure={reading.failure}
                connection={connection}
                resource="hosted zone"
                onRetry={reading.refresh}
              />
            )}
          </Container>
        ) : (
          <ZoneDetails zone={zone} />
        )}
        {readFinished && (
          <>
            <RecordsTable
              listing={records}
              connection={connection}
              selected={selected}
              onSelect={setSelected}
              actions={
                <RecordActions
                  zone={zone}
                  selected={selected}
                  connection={connection}
                  onChanged={() => {
                    refreshRecords();
                    reading.refresh();
                  }}
                />
              }
            />
            <TagsTable
              items={tags.items}
              loading={tags.loading}
              failure={tags.failure}
              connection={connection}
              onRetry={tags.refresh}
              actions={<TagsActions zoneId={id} tags={tags.items} connection={connection} onChanged={tags.refresh} />}
            />
          </>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export function ZonePage({ connection, params }: ScreenPageProps) {
  useShowsResources('hosted zones');
  const id = params.id ?? '';
  return isHostedZoneId(id) ? (
    <ZoneView key={JSON.stringify([id, connection.engineOrigin])} connection={connection} id={id} />
  ) : (
    <NotFound id={id} />
  );
}
