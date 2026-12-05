import type { AreaConnection } from '../../../components/emulator-line';
import type { ZoneTag } from '../tags-api';

interface TagsActionsProps {
  zoneId: string;
  tags: ZoneTag[] | undefined;
  connection: AreaConnection;
  onChanged: () => void;
}

export function TagsActions(_props: TagsActionsProps) {
  return null;
}
