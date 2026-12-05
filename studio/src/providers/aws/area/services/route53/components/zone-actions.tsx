import type { AreaConnection } from '../../../components/emulator-line';
import type { HostedZoneDetails } from '../zones-api';

interface ZoneActionsProps {
  zone: HostedZoneDetails | undefined;
  connection: AreaConnection;
  onChanged: () => void;
}

export function ZoneActions(props: ZoneActionsProps) {
  void props;
  return null;
}
