import type { TagRow } from '../../lib/tag-rows';
import type { ParameterFamily } from './parameter-group-api';

export const DESCRIPTION_LABEL = 'Description';

/** What the create form of either kind holds. */
export interface ParameterGroupDraft {
  name: string;
  description: string;
  family: ParameterFamily | undefined;
  tags: readonly TagRow[];
}

export const PARAMETER_GROUP_START: ParameterGroupDraft = { name: '', description: '', family: undefined, tags: [] };

/** Whether the form differs from how it opened. */
export function parameterGroupDiffers({ name, description, family, tags }: ParameterGroupDraft): boolean {
  return name !== '' || description !== '' || family !== undefined || tags.length > 0;
}

/** The message of each field that is not ready to send; the tags are checked by their own rules. */
export function parameterGroupErrors({ name, description, family }: ParameterGroupDraft, nameLabel: string) {
  return {
    name: name === '' ? `Enter a value for ${nameLabel}.` : undefined,
    description: description === '' ? `Enter a value for ${DESCRIPTION_LABEL}.` : undefined,
    family: family === undefined ? 'Choose a parameter group family.' : undefined,
  };
}
