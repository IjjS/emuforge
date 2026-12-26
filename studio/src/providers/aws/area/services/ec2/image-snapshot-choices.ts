import { createElement } from 'react';

import type { ChoiceSource } from '../../components/use-paged-choices';
import { InstanceSourceOption } from './instance-source-option';
import type { VolumeSnapshot } from './volume-api';
import { volumeSnapshotChoices } from './volume-queries';

/** The snapshot choices of the volume forms, drawn so that the closed field of an image form shows every value. */
export function imageSnapshotChoices(endpoint: string | undefined): ChoiceSource<VolumeSnapshot> {
  const source = volumeSnapshotChoices(endpoint);
  return {
    ...source,
    optionOf: (snapshot) => {
      const { description: details = '', ...option } = source.optionOf(snapshot);
      // Cloudscape cuts an option's own description to one line in the closed field; this content wraps.
      const wrapped = { ...option, labelContent: createElement(InstanceSourceOption, { id: option.label, details }) };
      return wrapped;
    },
  };
}
