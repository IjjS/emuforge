import type { ServiceScreen } from '../../../screens';
import { CreateRulePage } from '../pages/create-rule-page';
import { RulesPage } from '../pages/rules-page';
import { CREATE_RULE_PATH, RULES_PATH } from '../rule-paths';
import { NAVIGATION } from './repositories';

const LIST_TITLE = 'Pull through cache rules';
const CREATE_TITLE = 'Create pull through cache rule';
const navigation = { ...NAVIGATION, activeHref: RULES_PATH };

export const RULE_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [RULES_PATH],
    title: LIST_TITLE,
    crumbs: [{ text: LIST_TITLE }],
    navigation,
    Page: RulesPage,
  },
  {
    paths: [CREATE_RULE_PATH],
    title: CREATE_TITLE,
    crumbs: [{ text: LIST_TITLE, href: RULES_PATH }, { text: CREATE_TITLE }],
    navigation,
    Page: CreateRulePage,
  },
];
