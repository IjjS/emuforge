import { useEffect, useState } from 'react';

import { kmsKeyChoices, type KmsKeyChoice } from '../../../../components/kms-key-choices';
import { isKey } from './parameter-draft';

/** The key an edit starts on: the listed choice, or the reported key alone once the whole list was read without it. */
export interface StartKey {
  choice: KmsKeyChoice;
  /** The list was read to its end and the key is not in it (C2a). */
  unlisted: boolean;
}

/** The key as reported, standing in until the list is read or when the list lacks it. */
function stand(reported: string): KmsKeyChoice {
  return { id: reported, arn: reported, aliases: [] };
}

/**
 * The start of the key field of an edit (C2a, requirement P2): the key the parameter reports, found in the emulator's
 * enabled symmetric keys. Read once the form opens, not when the field opens, so the field shows the option of the
 * key before it is opened. Until the list says more, and when it cannot be read, the reported key stands as it is.
 */
export function useStartKey(endpoint: string | undefined, reported: string | undefined): StartKey | undefined {
  const [found, setFound] = useState<{ endpoint: string; reported: string; key: StartKey }>();
  useEffect(() => {
    if (endpoint === undefined || reported === undefined) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const source = kmsKeyChoices(endpoint, { spec: 'SYMMETRIC_DEFAULT' });
    void (async () => {
      let page = await source.read(endpoint, '', undefined, signal);
      for (;;) {
        const choice = page.items.find((key) => isKey(key, reported));
        if (choice !== undefined) return { choice, unlisted: false };
        if (page.next === undefined) return { choice: stand(reported), unlisted: true };
        page = await (page.readNext?.(signal) ?? source.read(endpoint, '', page.next, signal));
      }
    })().then(
      (key) => {
        if (!signal.aborted) setFound({ endpoint, reported, key });
      },
      () => undefined,
    );
    return () => {
      controller.abort();
    };
  }, [endpoint, reported]);

  if (endpoint === undefined || reported === undefined) return undefined;
  return found?.endpoint === endpoint && found.reported === reported
    ? found.key
    : { choice: stand(reported), unlisted: false };
}
