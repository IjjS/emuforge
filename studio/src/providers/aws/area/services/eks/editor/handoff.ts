import { useHandOverNote, type HandOverNote } from '../../../components/page-flash';

// How the edit page hands the update it submitted to the cluster's page: in the area's in-memory note, which lasts
// for that one visit and target, and never in the address or the history.

export function updateNote(updateId: string): HandOverNote {
  return { updateId };
}

/** The update the edit page submitted before it led to this visit. For the cluster's page. */
export function useSubmittedUpdateId(): string | undefined {
  const updateId = useHandOverNote()?.updateId;
  return typeof updateId === 'string' ? updateId : undefined;
}
