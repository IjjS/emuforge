import Box from '@cloudscape-design/components/box';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { CopyValue } from '../../../components/copy-value';

type ComposeHostEndpointProps = {
  engine: string | undefined;
  /** The port the emulator listens on for this resource: an instance's own, or that of a cluster's writer endpoint. */
  port: number | undefined;
} & (
  | {
      kind: 'cluster';
      /** The cluster's own `Port`, shown below the address, which can be another than its writer endpoint's. */
      reportedPort?: number | undefined;
    }
  | { kind: 'instance'; clusterId: string | undefined }
);

const LABEL = 'Compose host endpoint';
const NO_WRITER_PORT =
  'The Compose host endpoint is unavailable because the emulator did not return a writer endpoint with a usable port.';

export function ComposeHostEndpoint(resource: ComposeHostEndpointProps) {
  const { engine, port } = resource;
  const aurora = engine === 'aurora-postgresql' || engine === 'aurora-mysql';
  const supported =
    resource.kind === 'cluster' || resource.clusterId
      ? aurora
      : engine === 'postgres' || engine === 'mysql' || engine === 'mariadb';

  if (!supported) {
    return null;
  }
  if (port === undefined || !Number.isInteger(port) || port < 1 || port > 65535) {
    return resource.kind === 'cluster' ? (
      <Box variant="p" margin={{ bottom: 'l' }}>
        {NO_WRITER_PORT}
      </Box>
    ) : null;
  }

  const otherPortReported =
    resource.kind === 'cluster' && resource.reportedPort !== undefined && resource.reportedPort !== port;

  return (
    <Box margin={{ bottom: 'l' }}>
      <SpaceBetween size="xxs">
        <Box variant="strong">{LABEL}</Box>
        <CopyValue label={LABEL} value={`127.0.0.1:${port}`} />
        {otherPortReported && (
          <Box variant="p">
            {`If your SQL client has a separate port field, enter ${port}, not the Port reported below.`}
          </Box>
        )}
        <Box variant="p">
          If the emulator runs in Docker Compose with database ports published, run your SQL client on the machine
          running Compose.
        </Box>
      </SpaceBetween>
    </Box>
  );
}
