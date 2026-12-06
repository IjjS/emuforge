import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { Fragment } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { commentText, recordCountText, typeText } from '../format';
import type { HostedZoneDetails } from '../zones-api';

function NameServers({ servers }: { servers: readonly string[] }) {
  if (servers.length === 0) return '-';

  return (
    <CopyToClipboard
      variant="inline"
      textToCopy={servers.join('\n')}
      textToDisplay={servers.map((server, index) => (
        <Fragment key={index}>
          {index > 0 && <br />}
          <ValueText kind="address" value={server} />
        </Fragment>
      ))}
      copyButtonAriaLabel="Copy Name servers"
      copySuccessText="Name servers copied"
      copyErrorText="Name servers could not be copied"
      popoverRenderWithPortal={false}
    />
  );
}

export function ZoneDetails({ zone }: { zone: HostedZoneDetails }) {
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={2}
        minColumnWidth={220}
        items={[
          { label: 'Name', value: <ValueText kind="name" value={zone.name} /> },
          {
            label: 'Hosted zone ID',
            value: <CopyValue kind="name" label="Hosted zone ID" value={zone.id} none="-" />,
          },
          { label: 'Type', value: typeText(zone.private) },
          { label: 'Records', value: recordCountText(zone.recordCount) },
          { label: 'Comment', value: <ValueText kind="text" value={commentText(zone.comment)} /> },
          { label: 'Name servers', value: <NameServers servers={zone.nameServers} /> },
          ...(zone.private
            ? [
                {
                  label: 'VPCs',
                  value:
                    zone.vpcs.length === 0
                      ? '-'
                      : zone.vpcs.map(({ id, region }, index) => (
                          <div key={index}>
                            <ValueText kind="name" value={id} none="-" /> <ValueText kind="fixed" value={region} />
                          </div>
                        )),
                },
              ]
            : []),
        ]}
      />
    </Container>
  );
}

export function ZoneReadFailure({
  failure,
  connection,
  resource,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  resource: string;
  onRetry: () => void;
}) {
  const follow = useFollow();
  const state = readFailureState(failure, connection, resource);

  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="s">
        <div role="alert">
          <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
          {state.detail !== undefined && (
            <Box variant="p" color="inherit">
              {state.detail}
            </Box>
          )}
        </div>
        {state.recovery && (
          <Link href="/" onFollow={follow}>
            Connection status
          </Link>
        )}
        <Button onClick={onRetry}>Try again</Button>
      </SpaceBetween>
    </Box>
  );
}
