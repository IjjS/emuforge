import { NameText } from '../../../../components/name-text';
import { useHandOverNote, type HandOverNote, type PageFlash } from '../../../../components/page-flash';
import { STREAMS_PATH } from '../../entries';
import { StreamLink } from './stream-link';

// What a page hands to the list with an accepted write: `flash.handOver(...creationRequested(name))`. Only the name
// travels, in the area's memory, and never anything the stream was made with.

type HandOver = Parameters<PageFlash['handOver']>;

const CREATED = 'created';
const DELETED = 'deleted';

function note(outcome: string, stream: string): HandOverNote {
  return { outcome, stream };
}

/** The accepted stream is linked, since it can be on another page of the list. */
export function creationRequested(name: string): HandOver {
  const content = (
    <>
      Creation requested for <StreamLink name={name} inFlash />.
    </>
  );
  return [STREAMS_PATH, [{ type: 'success', content }], note(CREATED, name)];
}

export function deletionRequested(name: string): HandOver {
  const content = (
    <>
      Deletion requested for <NameText name={name} />.
    </>
  );
  return [STREAMS_PATH, [{ type: 'success', content }], note(DELETED, name)];
}

/** What was accepted just before this visit of the list. */
export function useListOutcome(): { accepted: boolean; created: string | undefined } {
  const handed = useHandOverNote();
  const stream = typeof handed?.stream === 'string' ? handed.stream : undefined;
  const accepted = stream !== undefined && (handed?.outcome === CREATED || handed?.outcome === DELETED);
  return { accepted, created: accepted && handed?.outcome === CREATED ? stream : undefined };
}
