import { NameText } from '../../../../components/name-text';
import { useHandOverNote, type PageFlash } from '../../../../components/page-flash';
import { streamPath } from '../../paths';

const UPDATED = 'destination-updated';

/** What the edit page hands to the stream's page: `flash.handOver(...destinationUpdateAccepted(name))`. */
export function destinationUpdateAccepted(name: string): Parameters<PageFlash['handOver']> {
  const content = (
    <>
      Destination update accepted for <NameText name={name} />.
    </>
  );
  return [streamPath(name), [{ type: 'success', content }], { outcome: UPDATED }];
}

/** Whether this visit opened with an accepted update. */
export function useUpdateAccepted(): boolean {
  return useHandOverNote()?.outcome === UPDATED;
}
