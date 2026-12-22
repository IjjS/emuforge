import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { RegistryAccountSection } from '../components/registry-account';
import { RegistryPolicySection } from '../components/registry-policy';
import { RegistryReplicationSection } from '../components/registry-replication';
import { RegistryScanningSection } from '../components/registry-scanning';
import { RegistrySigningSection } from '../components/registry-signing';
import { EXCLUSIONS_PATH } from '../registry-paths';

export function RegistrySettingsPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('registry settings');
  const handleFollow = useFollow();

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <Button href={EXCLUSIONS_PATH} onFollow={handleFollow}>
            Pull time update exclusions
          </Button>
        }
      >
        Registry settings
      </Header>
      <RegistryPolicySection connection={connection} />
      <RegistryReplicationSection connection={connection} />
      <RegistryScanningSection connection={connection} />
      <RegistrySigningSection connection={connection} />
      <RegistryAccountSection connection={connection} />
    </SpaceBetween>
  );
}
