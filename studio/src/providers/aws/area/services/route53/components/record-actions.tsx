import type { AreaConnection } from '../../../components/emulator-line';
import type { RecordRow } from '../records-api';
import type { HostedZoneDetails } from '../zones-api';

interface RecordActionsProps {
  zone: HostedZoneDetails | undefined;
  selected: RecordRow | undefined;
  connection: AreaConnection;
  onChanged: () => void;
}

export function RecordActions(props: RecordActionsProps) {
  void props;
  return null;
}
