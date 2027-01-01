import type { ServiceScreen } from '../../screens';
import { ClusterParameterGroupCreatePage, DbParameterGroupCreatePage } from './pages/parameter-group-create-page';
import { ClusterParameterGroupPage, DbParameterGroupPage } from './pages/parameter-group-page';
import { ClusterParameterGroupsPage, DbParameterGroupsPage } from './pages/parameter-groups-page';
import { PARAMETER_GROUP_WORDS, type ParameterGroupWords } from './parameter-group-kinds';

type Page = ServiceScreen['Page'];

/** The three screens of one kind: its list, "Create" and a group. */
function screensOf(
  { many, createTitle, listPath, createPath, navigation }: ParameterGroupWords,
  pages: { List: Page; Create: Page; Group: Page },
): ServiceScreen[] {
  const list = { text: many, href: listPath };
  return [
    { paths: [listPath], title: many, crumbs: [{ text: many }], navigation, Page: pages.List },
    {
      paths: [createPath],
      title: createTitle,
      crumbs: [list, { text: createTitle }],
      navigation,
      Page: pages.Create,
    },
    {
      paths: [`${listPath}/group/{name}`],
      title: ({ name }) => name ?? '',
      crumbs: ({ name }) => [list, { text: name ?? '' }],
      navigation,
      Page: pages.Group,
    },
  ];
}

/** RDS's parameter group screens of both kinds, which `screens.ts` collects; each kind's own entry active. */
export const PARAMETER_GROUP_SCREENS: readonly ServiceScreen[] = [
  ...screensOf(PARAMETER_GROUP_WORDS.db, {
    List: DbParameterGroupsPage,
    Create: DbParameterGroupCreatePage,
    Group: DbParameterGroupPage,
  }),
  ...screensOf(PARAMETER_GROUP_WORDS.cluster, {
    List: ClusterParameterGroupsPage,
    Create: ClusterParameterGroupCreatePage,
    Group: ClusterParameterGroupPage,
  }),
];
