import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { AWS_NAME, servicePath } from '../../identity';
import { type Service, SERVICES } from '../../services';
import { useFollow } from '../components/use-follow';

const SERVICE_COLUMNS = 3;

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

/** `services` as links, each to its page, in columns. */
function ServiceLinks({ services }: { services: readonly Service[] }) {
  const handleFollow = useFollow();
  const columns = serviceColumns(services);
  return (
    <ColumnLayout columns={Math.max(columns.length, 1)} variant="text-grid">
      {columns.map((column, index) => (
        <SpaceBetween size="xs" key={index}>
          {column.map((service) => (
            <Link key={service.route} href={servicePath(service)} onFollow={handleFollow}>
              {service.label}
            </Link>
          ))}
        </SpaceBetween>
      ))}
    </ColumnLayout>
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
            Services
          </Header>
        }
      >
        <ServiceLinks services={services} />
      </Container>
    </ContentLayout>
  );
}
