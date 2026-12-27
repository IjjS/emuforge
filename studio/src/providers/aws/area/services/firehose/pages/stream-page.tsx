import { createContext, useContext, useEffect, useRef } from 'react';

import { usePageFlash } from '../../../components/page-flash';
import type { ScreenPageProps } from '../../../screens';
import { StreamActions } from '../actions/stream-actions';
import { StreamTags } from '../actions/stream-tags';
import { streamNameFrom } from '../paths';
import { StreamDetailPage, type StreamSlotProps } from './detail/detail-page';
import { TargetVisit } from './edit/target-visit';
import { deletionRequested } from './list/outcomes';

const DeletionContext = createContext<(name: string) => void>(() => undefined);

function PageActions(slot: StreamSlotProps) {
  return <StreamActions {...slot} onDeletionRequested={useContext(DeletionContext)} />;
}

/** Mounted for the whole visit: the actions can be gone before an accepted deletion is answered. */
function StreamVisit(props: ScreenPageProps) {
  const flash = usePageFlash();
  const visiting = useRef(false);
  useEffect(() => {
    visiting.current = true;
    return () => {
      visiting.current = false;
    };
  }, []);

  function handleDeletionRequested(name: string) {
    if (!visiting.current) return;
    visiting.current = false;
    flash.handOver(...deletionRequested(name));
  }

  return (
    <DeletionContext value={handleDeletionRequested}>
      <StreamDetailPage {...props} Actions={PageActions} Tags={StreamTags} />
    </DeletionContext>
  );
}

export function StreamPage(props: ScreenPageProps) {
  return (
    <TargetVisit connection={props.connection} subject={streamNameFrom(props.params)}>
      <StreamVisit {...props} />
    </TargetVisit>
  );
}
