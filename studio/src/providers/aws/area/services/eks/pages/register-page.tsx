import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { REGISTER_CLUSTER_TITLE } from '../contracts';
import { RegisterForm } from '../registration/register-form';

export function RegisterClusterPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('clusters');
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="This saves a registration. Studio does not connect to the cluster.">
        {REGISTER_CLUSTER_TITLE}
      </Header>
      <RegisterForm key={connection.engineOrigin} connection={connection} />
    </SpaceBetween>
  );
}
