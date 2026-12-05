import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { spaceScaledL, spaceScaledXs } from '@cloudscape-design/design-tokens';

import { AWS_NAME, servicePath } from '../../identity';
import { type Service, SERVICES } from '../../services';
import { useFollow } from '../components/use-follow';

const SERVICE_COLUMNS = 3;
const SERVICES_LABEL = 'Services';

/**
 * `services` in at most three columns, each a contiguous run of the label-ordered list, so the order reads top to
 * bottom, then across; no column is left empty.
 */
function serviceColumns(services: readonly Service[]): Service[][] {
  if (services.length === 0) return [];
  const perColumn = Math.ceil(services.length / SERVICE_COLUMNS);
  const columns = Math.ceil(services.length / perColumn);
  return Array.from({ length: columns }, (_, column) => services.slice(column * perColumn, (column + 1) * perColumn));
}

/** One list of service links, with the same spacing when the columns stack. */
function ServiceLinks({ services }: { services: readonly Service[] }) {
  const handleFollow = useFollow();
  const columns = serviceColumns(services);
  return (
    <div role="list" aria-label={SERVICES_LABEL} style={{ marginInline: `calc(-1 * ${spaceScaledL})` }}>
      <ColumnLayout columns={Math.max(columns.length, 1)} borders="vertical" disableGutters>
        {columns.map((column, index) => (
          <div
            key={index}
            style={{
              paddingInline: spaceScaledL,
              paddingBlockEnd: index < columns.length - 1 ? spaceScaledXs : undefined,
            }}
          >
            <SpaceBetween size="xs">
              {column.map((service) => (
                <div key={service.route} role="listitem">
                  <Link href={servicePath(service)} onFollow={handleFollow}>
                    {service.label}
                  </Link>
                </div>
              ))}
            </SpaceBetween>
          </div>
        ))}
      </ColumnLayout>
    </div>
  );
}

interface IndexPageProps {
  /** The area's services, in label order; by default the build's. */
  services?: readonly Service[];
}

/** `/aws`, the area's index: EmuForge's description of the area and one list of services, each linking to its page. */
export function IndexPage({ services = SERVICES }: IndexPageProps) {
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="EmuForge Studio works with a local emulator of AWS services. It is a stand-alone tool, not the AWS console and not an AWS feature."
        >
          {AWS_NAME}
        </Header>
      }
    >
      <Container
        header={
          <Header variant="h2" counter={`(${String(services.length)})`}>
            {SERVICES_LABEL}
          </Header>
        }
      >
        <ServiceLinks services={services} />
      </Container>
    </ContentLayout>
  );
}
