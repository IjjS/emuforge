import type { ServiceScreen } from '../../../screens';
import {
  busFromParams,
  EDIT_RULE_PATH,
  EDIT_RULE_TITLE,
  ruleFromParams,
  rulePath,
  RULES_PATH,
  rulesPath,
} from '../format';
import { eventsNavigation } from '../navigation';
import { EditRulePage } from '../pages/edit-rule-page';

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [EDIT_RULE_PATH],
    title: EDIT_RULE_TITLE,
    crumbs: (params) => {
      const bus = busFromParams(params);
      const rule = ruleFromParams(params);
      return [
        { text: 'Rules', href: rulesPath(bus) },
        { text: rule, href: rulePath(bus, rule) },
        { text: EDIT_RULE_TITLE },
      ];
    },
    navigation: eventsNavigation(RULES_PATH),
    Page: EditRulePage,
  },
];
