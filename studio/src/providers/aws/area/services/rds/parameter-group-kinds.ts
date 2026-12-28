import type { ScreenNavigation } from '../../screens';
import {
  CLUSTER_PARAMETER_GROUPS_PATH,
  CLUSTER_PARAMETER_GROUPS_TITLE,
  PARAMETER_GROUPS_PATH,
  PARAMETER_GROUPS_TITLE,
} from './format';
import { CLUSTER_PARAMETER_GROUPS_NAVIGATION, PARAMETER_GROUPS_NAVIGATION } from './navigation';
import type { ParameterGroupKind } from './parameter-group-api';

/** What tells the screens of the two kinds of parameter group apart: their words and where they are. */
export interface ParameterGroupWords {
  /** "DB parameter group". */
  one: string;
  /** The plural: the list's title and the notice's word. */
  many: string;
  createTitle: string;
  /** What a group of the kind is for, below the title of "Create". */
  purpose: string;
  listPath: string;
  createPath: string;
  navigation: ScreenNavigation;
}

export const PARAMETER_GROUP_WORDS: Readonly<Record<ParameterGroupKind, ParameterGroupWords>> = {
  db: {
    one: 'DB parameter group',
    many: PARAMETER_GROUPS_TITLE,
    createTitle: 'Create DB parameter group',
    purpose: 'A DB parameter group is a named set of engine settings for DB instances.',
    listPath: PARAMETER_GROUPS_PATH,
    createPath: `${PARAMETER_GROUPS_PATH}/create`,
    navigation: PARAMETER_GROUPS_NAVIGATION,
  },
  cluster: {
    one: 'DB cluster parameter group',
    many: CLUSTER_PARAMETER_GROUPS_TITLE,
    createTitle: 'Create DB cluster parameter group',
    purpose: 'A DB cluster parameter group is a named set of engine settings for DB clusters.',
    listPath: CLUSTER_PARAMETER_GROUPS_PATH,
    createPath: `${CLUSTER_PARAMETER_GROUPS_PATH}/create`,
    navigation: CLUSTER_PARAMETER_GROUPS_NAVIGATION,
  },
};
