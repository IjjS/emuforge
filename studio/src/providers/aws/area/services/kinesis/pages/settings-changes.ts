import type { RequestFailure } from '../../../../../../lib/aws/request';
import { usePageFlash } from '../../../components/page-flash';
import { useInvalidateStreamReads } from '../queries';
import { isMissingKinesisResource } from '../streams-api';

export function useSettingsChanges(name: string, refresh: () => void) {
  const flash = usePageFlash();
  const invalidate = useInvalidateStreamReads();

  return {
    onSaved: (message: string) => {
      flash.show([{ type: 'success', content: message }]);
      invalidate(name);
      refresh();
    },
    onFailure: (failure: RequestFailure) => {
      if (isMissingKinesisResource(failure)) refresh();
    },
  };
}
